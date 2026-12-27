<?php

namespace App\Console\Commands;

use App\Models\User;
use Illuminate\Console\Command;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Validator;

class CreateAdministrator extends Command
{
    protected $signature = 'meridiano:admin {email : Correo del administrador} {--name=Administrador : Nombre visible}';

    protected $description = 'Crea el primer administrador de Meridiano';

    public function handle(): int
    {
        if (User::query()->where('role', 'admin')->exists()) {
            $this->error('Ya hay un administrador. Gestiona las cuentas desde la aplicación.');

            return self::FAILURE;
        }

        $attributes = [
            'name' => trim((string) $this->option('name')),
            'email' => mb_strtolower(trim((string) $this->argument('email'))),
            'password' => (string) $this->secret('Contraseña (mínimo 12 caracteres)'),
        ];

        $validator = Validator::make($attributes, [
            'name' => ['required', 'string', 'max:120'],
            'email' => ['required', 'email:rfc', 'max:254'],
            'password' => ['required', 'string', 'min:12', function (string $attribute, string $value, \Closure $fail): void {
                if (strlen($value) > 72 || str_contains($value, "\0")) {
                    $fail('Usa una contraseña de hasta 72 bytes y sin caracteres nulos.');
                }
            }],
        ]);

        if ($validator->fails()) {
            foreach ($validator->errors()->all() as $error) {
                $this->error($error);
            }

            return self::FAILURE;
        }

        if ($attributes['password'] !== $this->secret('Repite la contraseña')) {
            $this->error('Las contraseñas no coinciden.');

            return self::FAILURE;
        }

        try {
            $created = DB::transaction(function () use ($attributes): bool {
                if (DB::getDriverName() === 'pgsql') {
                    DB::statement('LOCK TABLE users IN SHARE ROW EXCLUSIVE MODE');
                }

                if (User::query()->where('role', 'admin')->exists()) {
                    return false;
                }

                User::query()->create($attributes + ['role' => 'admin', 'active' => true]);

                return true;
            });
        } catch (UniqueConstraintViolationException) {
            $this->error('Ya existe una cuenta con ese correo.');

            return self::FAILURE;
        }

        if (! $created) {
            $this->error('Ya hay un administrador. Gestiona las cuentas desde la aplicación.');

            return self::FAILURE;
        }

        $this->info('Administrador creado.');

        return self::SUCCESS;
    }
}
