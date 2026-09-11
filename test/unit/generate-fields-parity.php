<?php
require '/Users/joetannenbaum/Dev/cloud-cli/vendor/autoload.php';
$app = require '/Users/joetannenbaum/Dev/cloud-cli/bootstrap/app.php';

use App\Commands\ApplicationList;

$cmd = new ApplicationList();
$ref = new ReflectionMethod($cmd, 'filterByFields');

$cases = [
  ['name' => 'flat exact', 'data' => ['id' => 'app-1', 'name' => 'Site', 'slug' => 'site'], 'fields' => 'name'],
  ['name' => 'flat multiple', 'data' => ['id' => 'app-1', 'name' => 'Site', 'slug' => 'site'], 'fields' => 'id,slug'],
  ['name' => 'whitespace trimmed', 'data' => ['id' => 'app-1', 'name' => 'Site'], 'fields' => ' id , name '],
  ['name' => 'nested exact', 'data' => ['id' => 'a', 'organization' => ['id' => 'o1', 'slug' => 'acme']], 'fields' => 'organization.slug'],
  ['name' => 'nested whole object by prefix', 'data' => ['id' => 'a', 'organization' => ['id' => 'o1', 'slug' => 'acme']], 'fields' => 'organization'],
  ['name' => 'through array of objects', 'data' => ['id' => 'a', 'environments' => [['id' => 'e1', 'name' => 'prod'], ['id' => 'e2', 'name' => 'stg']]], 'fields' => 'environments.name'],
  ['name' => 'array of scalars', 'data' => ['id' => 'a', 'environmentIds' => ['e1', 'e2']], 'fields' => 'environmentIds'],
  ['name' => 'empty array preserved', 'data' => ['id' => 'a', 'deployments' => []], 'fields' => 'deployments'],
  ['name' => 'null value', 'data' => ['id' => 'a', 'slackChannel' => null], 'fields' => 'slackChannel'],
  ['name' => 'unknown field ignored', 'data' => ['id' => 'a', 'name' => 'Site'], 'fields' => 'nope'],
  ['name' => 'partial unknown', 'data' => ['id' => 'a', 'name' => 'Site'], 'fields' => 'nope,name'],
  ['name' => 'list payload', 'data' => [['id' => 'a', 'name' => 'A'], ['id' => 'b', 'name' => 'B']], 'fields' => 'name'],
  ['name' => 'deep nesting', 'data' => ['a' => ['b' => ['c' => 1, 'd' => 2]]], 'fields' => 'a.b.c'],
  ['name' => 'prefix does not match sibling', 'data' => ['name' => 'x', 'nameserver' => 'y'], 'fields' => 'name'],
  ['name' => 'numeric-looking object key', 'data' => ['vars' => ['8080' => 'port', 'HOST' => 'h']], 'fields' => 'vars'],
  ['name' => 'booleans and numbers', 'data' => ['on' => true, 'count' => 3, 'ratio' => 1.5], 'fields' => 'on,count,ratio'],
  ['name' => 'nested array in array', 'data' => ['envs' => [['tags' => ['a','b']],['tags' => []]]], 'fields' => 'envs.tags'],
  ['name' => 'object with unknown field only', 'data' => ['id' => 'a', 'name' => 'N'], 'fields' => 'nope'],
  ['name' => 'list with unknown field only', 'data' => [['id' => 'a'], ['id' => 'b']], 'fields' => 'nope'],
  ['name' => 'nested object fully filtered out', 'data' => ['a' => ['b' => 1]], 'fields' => 'a.zzz'],
  ['name' => 'empty object input', 'data' => [], 'fields' => 'name'],
  ['name' => 'nested empty array survives', 'data' => ['a' => ['b' => []]], 'fields' => 'a'],
];

$out = [];
foreach ($cases as $case) {
    $out[] = [
        'name' => $case['name'],
        'data' => $case['data'],
        'fields' => $case['fields'],
        'expected' => $ref->invoke($cmd, $case['data'], $case['fields']),
    ];
}
echo json_encode($out, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES), "\n";
