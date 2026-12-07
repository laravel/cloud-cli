/**
 * Skips mutants in human output, which has no tests on purpose (the contract is pinned; the look
 * still moves). Without this they are most of what survives, and every one costs a test run.
 *
 * Three places count as human output:
 * - what a `ui.*` call is told to draw, short of any callback it is handed, since `ui.spin` and
 *   `ui.task` run the command's real work;
 * - the intro title, the first argument of `this.begin` and `this.open`;
 * - oclif's help text: a command's static `description`, `summary` and `examples`, and the help
 *   fields of its static `flags` and `args`. Only there: models carry `description` and
 *   `summary` as data.
 */
import { declareValuePlugin, PluginKind } from '@stryker-mutator/api/plugin'

const HELP_TEXT = new Set(['description', 'summary', 'examples', 'usage'])
const HELP_FIELDS = new Set(['description', 'summary', 'helpGroup', 'helpValue'])
const DEFINITIONS = new Set(['flags', 'baseFlags', 'args'])

const keyName = (node) => node.key?.name ?? node.key?.value

function isUiCall(node) {
  return (
    node.type === 'CallExpression' &&
    node.callee.type === 'MemberExpression' &&
    node.callee.object.type === 'Identifier' &&
    node.callee.object.name === 'ui'
  )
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
