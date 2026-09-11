<?php
require '/Users/joetannenbaum/Dev/cloud-cli/vendor/autoload.php';
use Laravel\AgentDetector\AgentDetector;

$cases = [
  'no agent'                      => [],
  'claude code'                   => ['CLAUDECODE' => '1'],
  'claude code empty string'      => ['CLAUDECODE' => ''],
  'claude code zero'              => ['CLAUDECODE' => '0'],
  'claude code cowork'            => ['CLAUDECODE' => '1', 'CLAUDE_CODE_IS_COWORK' => '1'],
  'cursor'                        => ['CURSOR_AGENT' => '1'],
  'cursor wins over claude'       => ['CURSOR_AGENT' => '1', 'CLAUDECODE' => '1'],
  'gemini'                        => ['GEMINI_CLI' => '1'],
  'codex via thread id'           => ['CODEX_THREAD_ID' => 'abc'],
  'augment'                       => ['AUGMENT_AGENT' => '1'],
  'opencode client'               => ['OPENCODE_CLIENT' => '1'],
  'amp'                           => ['AMP_CURRENT_THREAD_ID' => 'x'],
  'replit'                        => ['REPL_ID' => 'x'],
  'copilot model'                 => ['COPILOT_MODEL' => 'gpt'],
  'copilot cli'                   => ['COPILOT_CLI' => '1'],
  'antigravity'                   => ['ANTIGRAVITY_AGENT' => '1'],
  'pi'                            => ['PI_CODING_AGENT' => '1'],
  'kiro'                          => ['KIRO_AGENT_PATH' => '/x'],
  'AI_AGENT override'             => ['AI_AGENT' => 'my-bot'],
  'AI_AGENT blank ignored'        => ['AI_AGENT' => '   '],
  'AI_AGENT github-copilot'       => ['AI_AGENT' => 'github-copilot'],
  'AI_AGENT github-copilot-cli'   => ['AI_AGENT' => 'github-copilot-cli'],
  'AI_AGENT claude-code prefix'   => ['AI_AGENT' => 'claude-code-1m'],
  'AI_AGENT beats env vars'       => ['AI_AGENT' => 'my-bot', 'CURSOR_AGENT' => '1'],
  'blank AI_AGENT falls through'  => ['AI_AGENT' => '', 'CURSOR_AGENT' => '1'],
];

$all = ['AI_AGENT','CLAUDECODE','CLAUDE_CODE','CLAUDE_CODE_IS_COWORK','CURSOR_AGENT','GEMINI_CLI',
        'CODEX_SANDBOX','CODEX_CI','CODEX_THREAD_ID','AUGMENT_AGENT','OPENCODE_CLIENT','OPENCODE',
        'AMP_CURRENT_THREAD_ID','REPL_ID','COPILOT_MODEL','COPILOT_ALLOW_ALL','COPILOT_GITHUB_TOKEN',
        'COPILOT_CLI','ANTIGRAVITY_AGENT','PI_CODING_AGENT','KIRO_AGENT_PATH'];

$out = [];
foreach ($cases as $name => $env) {
    foreach ($all as $v) { putenv($v); unset($_ENV[$v], $_SERVER[$v]); }
    foreach ($env as $k => $val) { putenv("$k=$val"); $_ENV[$k] = $val; }
    $r = AgentDetector::detect();
    $out[] = ['name' => $name, 'env' => $env, 'agent' => $r->isAgent ? $r->name : null];
}
echo json_encode($out, JSON_PRETTY_PRINT), "\n";
