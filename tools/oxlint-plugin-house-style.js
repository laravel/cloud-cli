/**
 * House style rules oxlint does not ship.
 *
 * `padding-line-between-statements` is not implemented in oxlint (it errors as "not found in
 * plugin 'eslint'"), so the blank-line conventions live here as a custom JS plugin.
 *
 * The convention: declarations, control flow and returns each get breathing room. Consecutive
 * `const`/`let` declarations are treated as one group and may sit together — separating every
 * single declaration reads worse than it sounds.
 */

const DECLARATIONS = new Set(['VariableDeclaration'])

const CONTROL_FLOW = new Set([
  'IfStatement',
  'ForStatement',
  'ForInStatement',
  'ForOfStatement',
  'WhileStatement',
  'DoWhileStatement',
  'SwitchStatement',
  'TryStatement',
])

const isDeclaration = (node) => DECLARATIONS.has(node.type)
const isControlFlow = (node) => CONTROL_FLOW.has(node.type)
const isReturn = (node) => node.type === 'ReturnStatement'

/** Why a blank line is required between these two statements, or null if it isn't. */
function requiredBecause(previous, next) {
  if (isDeclaration(previous) && isDeclaration(next)) {
    return null
  }

  if (isReturn(next)) {
    return 'before a return'
  }

  if (isDeclaration(next) || isDeclaration(previous)) {
    return 'around a declaration'
  }

  if (isControlFlow(next) || isControlFlow(previous)) {
    return 'around a control-flow statement'
  }

  return null
}

const paddedStatements = {
  meta: { fixable: 'whitespace' },

  create(context) {
    const check = (statements) => {
      for (let index = 1; index < statements.length; index += 1) {
        const previous = statements[index - 1]
        const next = statements[index]

        const reason = requiredBecause(previous, next)

        if (reason === null) {
          continue
        }

        // A blank line means at least one empty row between the two statements.
        const gap = next.loc.start.line - previous.loc.end.line

        if (gap >= 2) {
          continue
        }

        context.report({
          message: `Expected a blank line ${reason}.`,
          node: next,
          fix(fixer) {
            return fixer.insertTextBefore(next, '\n')
          },
        })
      }
    }

    return {
      Program(node) {
        check(node.body)
      },
      BlockStatement(node) {
        check(node.body)
      },
      StaticBlock(node) {
        check(node.body)
      },
      SwitchCase(node) {
        check(node.consequent)
      },
    }
  },
}

export default {
  meta: { name: 'house-style' },
  rules: { 'padded-statements': paddedStatements },
}
