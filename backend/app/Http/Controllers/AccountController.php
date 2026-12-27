<?php

namespace App\Http\Controllers;

use App\Models\User;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

final class AccountController
{
    public function csrf(Request $request): JsonResponse
    {
        return response()->json(['token' => $request->session()->token()])
            ->header('Cache-Control', 'private, no-store');
    }

    public function login(Request $request): JsonResponse
    {
        $request->merge(['email' => $this->normalizeEmail($request->input('email'))]);
        $credentials = $request->validate([
            'email' => ['required', 'email', 'max:254'],
            'password' => ['required', 'string', 'max:72'],
        ]);
        $key = 'meridiano:login:'.hash('sha256', $credentials['email'].'|'.$request->ip());
        if (RateLimiter::tooManyAttempts($key, 8)) {
            return response()->json(['message' => 'Demasiados intentos. Espera antes de volver a intentarlo.'], 429)
                ->header('Retry-After', (string) RateLimiter::availableIn($key));
        }

        RateLimiter::hit($key, 60);
        if (strlen($credentials['password']) > 72 || str_contains($credentials['password'], "\0") || ! Auth::attempt([...$credentials, 'active' => true])) {
            throw ValidationException::withMessages([
                'email' => ['Las credenciales no son válidas.'],
            ]);
        }

        RateLimiter::clear($key);
        $request->session()->regenerate();
        $guard = Auth::guard();
        $request->session()->put(
            'password_hash_'.Auth::getDefaultDriver(),
            $guard->hashPasswordForCookie($guard->user()->getAuthPassword()),
        );

        return $this->me($request);
    }

    public function me(Request $request): JsonResponse
    {
        return response()->json([
            'user' => $this->serialize($request->user()),
            'csrf_token' => $request->session()->token(),
        ])->header('Cache-Control', 'private, no-store');
    }

    public function logout(Request $request): Response
    {
        Auth::logout();
        $request->session()->invalidate();
        $request->session()->regenerateToken();

        return response()->noContent();
    }

    public function index(Request $request): JsonResponse
    {
        $this->requireAdmin($request);

        return response()->json(User::query()->orderBy('name')->orderBy('id')->get()->map($this->serialize(...)));
    }

    public function store(Request $request): JsonResponse
    {
        $this->requireAdmin($request);
        $data = $this->validateUser($request);
        try {
            $user = new User;
            $user->forceFill($data + ['active' => true, 'role' => 'member'])->save();
        } catch (UniqueConstraintViolationException) {
            throw ValidationException::withMessages(['email' => ['Ya existe una cuenta con ese correo.']]);
        }

        return response()->json($this->serialize($user), 201);
    }

    public function update(Request $request, int $user): JsonResponse
    {
        $this->requireAdmin($request);
        $data = $this->validateUser($request, $user);

        try {
            $updated = DB::transaction(function () use ($request, $user, $data): User {
                // Acquiring administrator rows in the same order keeps the last-admin check atomic.
                $admins = User::query()->where('role', 'admin')->where('active', true)
                    ->orderBy('id')->lockForUpdate()->get(['id']);
                abort_unless($admins->contains('id', $request->user()->id), 403);
                $account = User::query()->lockForUpdate()->findOrFail($user);
                $isActiveAdmin = $account->active && $account->role === 'admin';
                $willBeActiveAdmin = ($data['active'] ?? $account->active) && ($data['role'] ?? $account->role) === 'admin';
                if ($isActiveAdmin && ! $willBeActiveAdmin && $admins->count() <= 1) {
                    throw ValidationException::withMessages([
                        'role' => ['Debe quedar al menos un administrador activo.'],
                    ]);
                }
                $account->forceFill($data)->save();

                return $account;
            });
        } catch (UniqueConstraintViolationException) {
            throw ValidationException::withMessages(['email' => ['Ya existe una cuenta con ese correo.']]);
        }

        return response()->json($this->serialize($updated));
    }

    private function validateUser(Request $request, ?int $user = null): array
    {
        if ($request->has('email')) {
            $request->merge(['email' => $this->normalizeEmail($request->input('email'))]);
        }
        $required = $user === null ? 'required' : 'sometimes';
        $emailUnique = Rule::unique('users', 'email');
        if ($user !== null) {
            $emailUnique->ignore($user);
        }
        $data = $request->validate([
            'name' => [$required, 'required', 'string', 'max:100'],
            'email' => [$required, 'required', 'email', 'max:254', $emailUnique],
            'password' => [$required, 'required', 'string', 'min:12', 'max:72'],
            'role' => ['sometimes', 'required', Rule::in(['admin', 'member'])],
            'active' => ['sometimes', 'required', 'boolean'],
        ]);
        if (isset($data['password']) && (strlen($data['password']) > 72 || str_contains($data['password'], "\0"))) {
            throw ValidationException::withMessages(['password' => ['La contraseña tiene más de 72 bytes o contiene un carácter no válido.']]);
        }

        return $data;
    }

    private function normalizeEmail(mixed $email): mixed
    {
        return is_string($email) ? mb_strtolower(trim($email)) : $email;
    }

    private function requireAdmin(Request $request): void
    {
        abort_unless($request->user()->role === 'admin', 403, 'Se requiere el rol de administrador.');
    }

    private function serialize(User $user): array
    {
        return [
            'id' => $user->id,
            'name' => $user->name,
            'email' => $user->email,
            'role' => $user->role,
            'active' => $user->active,
        ];
    }
}
