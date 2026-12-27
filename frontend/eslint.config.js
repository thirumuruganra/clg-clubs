import { readFileSync } from 'node:fs'
import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import { defineConfig, globalIgnores } from 'eslint/config'

const downloadedIcons = readFileSync(new URL('./index.html', import.meta.url), 'utf8').match(/icon_names=([\w,]+)/)[1].split(',')

// The icon font holds only the names listed in index.html; any other name shows as plain text.
// Checks what is inside a `material-symbols-outlined` element, and every value named `icon` or `somethingIcon`.
const iconIsDownloaded = {
  create(context) {
    const check = (node) => {
      if (node.type === 'JSXExpressionContainer') return check(node.expression)
      if (node.type === 'ConditionalExpression') return [node.consequent, node.alternate].forEach(check)
      if (node.type === 'Literal' || node.type === 'JSXText') {
        const name = String(node.value).trim()
        if (name && !downloadedIcons.includes(name)) context.report({ node, message: `Add icon "${name}" to icon_names in index.html.` })
        return
      }
      const variable = node.type === 'MemberExpression' ? node.property : node
      if (!/icon$/i.test(variable.name)) context.report({ node, message: 'Cannot check this icon name. Use text, or a variable whose name ends in "icon".' })
    }
    const checkNamed = (key, value) => {
      if (value && value.type !== 'AssignmentPattern' && /icon$/i.test(key.name)) check(value)
    }
    return {
      JSXElement({ openingElement, children }) {
        const className = openingElement.attributes.find((attribute) => attribute.name?.name === 'className')
        if (className && context.sourceCode.getText(className).includes('material-symbols-outlined')) children.forEach(check)
      },
      JSXAttribute: (node) => checkNamed(node.name, node.value),
      Property: (node) => checkNamed(node.key, node.value),
      VariableDeclarator: (node) => checkNamed(node.id, node.init),
      AssignmentPattern: (node) => checkNamed(node.left, node.right),
    }
  },
}

export default defineConfig([
  globalIgnores(['dist']),
  {
    files: ['**/*.{js,jsx}'],
    extends: [
      js.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      ecmaVersion: 2020,
      globals: globals.browser,
      parserOptions: {
        ecmaVersion: 'latest',
        ecmaFeatures: { jsx: true },
        sourceType: 'module',
      },
    },
    plugins: { local: { rules: { 'icon-is-downloaded': iconIsDownloaded } } },
    rules: {
      'local/icon-is-downloaded': 'error',
      'no-unused-vars': ['error', { varsIgnorePattern: '^[A-Z_]' }],
    },
  },
])
