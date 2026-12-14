/**
 * Skips mutants in human output, which has no tests on purpose (the contract is pinned; the look
 * still moves). Without this they are most of what survives, and every one costs a test run.
 *
 * These count as human output:
 * - what a `ui.*` call is told to draw, short of any callback it is handed, since `ui.spin` and
 *   `ui.task` run the command's real work; and a whole `ui.*` statement handed no callback;
 * - an `if` that only makes such calls, condition included;
 * - everything after `this.respond(...)` in the same block, or a block around it: on a JSON run
 *   `respond` ends the command, so only a person gets further;
 * - the `prompt` and `announce` options, which headless runs never read;
 * - the intro title, the first argument of `this.begin` and `this.open`;
 * - oclif's help text: a command's static `description`, `summary` and `examples`, and the help
 *   fields of its static `flags` and `args`. Only there: models carry `description` and
 *   `summary` as data.
 */
import { declareValuePlugin, PluginKind } from '@stryker-mutator/api/plugin'

const HELP_TEXT = new Set(['description', 'summary', 'examples', 'usage'])
const HELP_FIELDS = new Set(['description', 'summary', 'helpGroup', 'helpValue'])
const DEFINITIONS = new Set(['flags', 'baseFlags', 'args'])
const INTERACTIVE_ONLY = new Set(['prompt', 'announce'])

const keyName = (node) => node.key?.name ?? node.key?.value

function isUiCall(node) {
  return (
    node.type === 'CallExpression' &&
    node.callee.type === 'MemberExpression' &&
    node.callee.object.type === 'Identifier' &&
    node.callee.object.name === 'ui'
  )
}

const unwrap = (node) => (node.type === 'AwaitExpression' ? node.argument : node)

const isFunctionNode = (node) =>
  ['ArrowFunctionExpression', 'FunctionExpression', 'FunctionDeclaration'].includes(node.type)

/** A `ui.*` statement that runs none of the command's work: no callback goes in. */
function isUiOnlyStatement(node) {
  if (node.type !== 'ExpressionStatement') {
    return false
  }

  const call = unwrap(node.expression)

  return isUiCall(call) && !call.arguments.some(isFunctionNode)
}

const isUiOnly = (node) =>
  node.type === 'BlockStatement'
    ? node.body.length > 0 && node.body.every(isUiOnlyStatement)
    : isUiOnlyStatement(node)

function isRespond(node) {
  const expression =
    node.type === 'ExpressionStatement' || node.type === 'ReturnStatement'
      ? (node.argument ?? node.expression)
      : null
  const call = expression === null || expression === undefined ? null : unwrap(expression)

  return (
    call?.type === 'CallExpression' &&
    call.callee.type === 'MemberExpression' &&
    call.callee.object.type === 'ThisExpression' &&
    call.callee.property.name === 'respond'
  )
}

/** Reasons that hold anywhere up to the enclosing function, whatever statement is in between. */
function personOnly(path) {
  for (let current = path; current !== null; current = current.parentPath) {
    if (current.isObjectProperty() && INTERACTIVE_ONLY.has(keyName(current.node))) {
      return 'Human output: an option only a prompt reads.'
    }
  }

  for (let current = path; current !== null; current = current.parentPath) {
    const { node } = current

    if (current !== path && current.isFunction()) {
      return undefined
    }

    if (current === path && isUiOnlyStatement(node)) {
      return 'Human output: a `ui` statement.'
    }

    if (current.isIfStatement() && isUiOnly(node.consequent)) {
      if (node.alternate === null || node.alternate === undefined || isUiOnly(node.alternate)) {
        return 'Human output: an `if` that only draws.'
      }
    }

    if (
      current.parentPath?.isBlockStatement() &&
      current.getAllPrevSiblings().some((sibling) => isRespond(sibling.node))
    ) {
      return 'Human output: after `respond`, which ends a JSON run.'
    }
  }

  return undefined
}

function isIntro(node) {
  return (
    node.type === 'CallExpression' &&
    node.callee.type === 'MemberExpression' &&
    node.callee.object.type === 'ThisExpression' &&
    ['begin', 'open'].includes(node.callee.property.name)
  )
}

function shouldIgnore(path) {
  const reason = personOnly(path)

  if (reason !== undefined) {
    return reason
  }

  let inHelpField = false

  let previous = null

  for (
    let current = path;
    current !== null;
    previous = current.node, current = current.parentPath
  ) {
    const { node } = current

    if (current !== path && current.isFunction()) {
      return undefined
    }

    if (isUiCall(node) && current !== path) {
      return 'Human output: what a `ui` call draws.'
    }

    if (isIntro(node) && previous === node.arguments[0]) {
      return 'Human output: the intro title.'
    }

    if (current.isObjectProperty() && HELP_FIELDS.has(keyName(node))) {
      inHelpField = true
    }

    if (current.isClassProperty() && node.static) {
      const name = keyName(node)

      return HELP_TEXT.has(name) || (DEFINITIONS.has(name) && inHelpField)
        ? 'Human output: help text.'
        : undefined
    }

    if (current.isStatement() && !current.isBlockStatement()) {
      return undefined
    }
  }

  return undefined
}

export const strykerPlugins = [
  declareValuePlugin(PluginKind.Ignore, 'human-output', { shouldIgnore }),
]
