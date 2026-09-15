<?php

/**
 * Dumps the `config_schema` each database type serves, straight from the classes that build it.
 *
 * `/databases/types` returns exactly this — `DatabaseTypesController` calls
 * `$type->configClass()::openApiSchema()` and maps `toArray()` over it — so the fixture is what
 * the CLI will actually be validated against, rather than something transcribed by hand and left
 * to rot. Re-run it when Cloud changes a bound or an enum:
 *
 *   php test/unit/generate-database-schemas.php > test/unit/database-schemas.json
 */

require '/Users/joetannenbaum/Herd/cloud/vendor/autoload.php';
$app = require '/Users/joetannenbaum/Herd/cloud/bootstrap/app.php';
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();

use App\Enums\DatabaseType;
use App\Support\OpenApi\SchemaProperty;

$schemas = [];

foreach (DatabaseType::cases() as $type) {
    $schemas[$type->value] = array_values(array_map(
        fn (SchemaProperty $property) => $property->toArray(),
        $type->configClass()::openApiSchema(),
    ));
}

echo json_encode($schemas, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES), PHP_EOL;
