<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpFoundation\Response;

final class RejectNulInput
{
    public function handle(Request $request, Closure $next): Response
    {
        $input = $request->all();
        array_walk_recursive($input, function (mixed $value): void {
            if (is_string($value) && str_contains($value, "\0")) {
                throw ValidationException::withMessages([
                    'input' => ['Los datos contienen un carácter nulo no permitido.'],
                ]);
            }
        });

        return $next($request);
    }
}
