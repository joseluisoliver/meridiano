<?php

declare(strict_types=1);

namespace Database\Seeders;

use Illuminate\Database\Seeder;

final class DatabaseSeeder extends Seeder
{
    public function run(): void
    {
        if (config('meridiano.demo_seed')) {
            $this->call(DemoSeeder::class);
        }
    }
}
