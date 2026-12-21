// @ts-check
import js from '@eslint/js';
import { defineConfig } from 'eslint/config';
import tseslint from 'typescript-eslint';

const THROUGH_INDEX = [
    {
        regex: String.raw`^\.\./(?!(?:\.\./)*(?:[a-z0-9-]+/)+index\.js$)`,
        message: `Import another module only through its index.ts.`,
    },
    {
        regex: String.raw`^\./[a-z0-9-]+/(?!index\.js$)`,
        message: `Import another module only through its index.ts.`,
    },
];

function forbidParts(parts, message) {
    return { regex: `(^|/)(${parts.join('|')})/`, message: `${message}.` };
}

function restrictedImports(...patterns) {
    return ['error', { patterns: [...THROUGH_INDEX, ...patterns] }];
}

const ONE_PARAMETER = [
    'FunctionDeclaration',
    'VariableDeclarator > ArrowFunctionExpression',
    'VariableDeclarator > FunctionExpression',
    'MethodDefinition > FunctionExpression',
    'Property > ArrowFunctionExpression',
    'Property > FunctionExpression',
    'TSMethodSignature',
    'TSDeclareFunction',
]
    .map((selector) => `${selector}[params.length>1]`)
    .join(', ');

const INTEGRATION_INDEX = /(?:^|\/)integrations\/([a-z0-9-]+)\/index\.js$/;

/** @type {import('eslint').Rule.RuleModule} */
const integrationNamespace = {
    meta: { type: 'problem', schema: [] },
    create(context) {
        return {
            ImportDeclaration(node) {
                const source = String(node.source.value);
                const folder = INTEGRATION_INDEX.exec(source)?.[1];
                if (folder === undefined) return;
                const name = folder.replace(/-([a-z0-9])/g, (_match, letter) => letter.toUpperCase());
                const [specifier] = node.specifiers;
                const isNamespace = node.specifiers.length === 1 && specifier?.type === 'ImportNamespaceSpecifier';
                if (isNamespace && specifier.local.name === name) return;
                context.report({
                    node,
                    message: `Import an integration as a namespace named after it: \`import * as ${name} from '${source}'\`.`,
                });
            },
        };
    },
};

export default defineConfig(
    { ignores: ['dist/', 'node_modules/'] },
    js.configs.recommended,
    tseslint.configs.strictTypeChecked,
    tseslint.configs.stylisticTypeChecked,
    {
        languageOptions: {
            parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
        },
        plugins: { pen: { rules: { 'integration-namespace': integrationNamespace } } },
        rules: {
            'pen/integration-namespace': 'error',
            'no-nested-ternary': 'error',
            '@typescript-eslint/switch-exhaustiveness-check': ['error', { requireDefaultForNonUnion: true }],
            '@typescript-eslint/explicit-module-boundary-types': 'error',
            '@typescript-eslint/restrict-template-expressions': ['error', { allowNumber: true }],
            'no-restricted-syntax': [
                'error',
                { selector: 'ExportAllDeclaration', message: 'Name each export: no `export *`.' },
                { selector: 'ExportDefaultDeclaration', message: 'No default exports.' },
                {
                    selector: ONE_PARAMETER,
                    message:
                        'Functions take at most one parameter: pass an object, typed <FunctionName>Params, when they need more.',
                },
            ],
            '@typescript-eslint/naming-convention': [
                'error',
                { selector: 'default', format: ['camelCase'], leadingUnderscore: 'allow' },
                { selector: 'variable', format: ['camelCase', 'UPPER_CASE'], leadingUnderscore: 'allow' },
                { selector: 'typeLike', format: ['PascalCase'] },
                { selector: 'enumMember', format: ['PascalCase'] },
                // Keys of outside formats: JSON, environment variables, HTTP headers.
                { selector: ['objectLiteralProperty', 'typeProperty', 'objectLiteralMethod'], format: null },
                { selector: 'import', format: null },
            ],
        },
    },
    {
        files: ['src/platform/**'],
        rules: {
            'no-restricted-imports': restrictedImports(
                forbidParts(['cli', 'modules', 'integrations'], 'platform/ uses only platform/'),
            ),
        },
    },
    {
        files: ['src/integrations/**'],
        rules: {
            'no-restricted-imports': restrictedImports(
                forbidParts(['cli', 'modules'], 'integrations/ use only platform/'),
                {
                    regex: String.raw`^\.\./[a-z0-9-]+/`,
                    message: `An integration never uses another one: combine them in a module.`,
                },
            ),
        },
    },
    {
        files: ['src/modules/**'],
        rules: {
            'no-restricted-imports': restrictedImports(forbidParts(['cli'], 'modules/ never use cli/')),
        },
    },
    {
        files: ['src/cli/**'],
        rules: {
            'no-restricted-imports': restrictedImports(
                forbidParts(
                    ['integrations'],
                    'cli/ uses modules, not integrations: re-export the type from the module',
                ),
            ),
        },
    },
    {
        files: ['test/**'],
        rules: { 'no-restricted-imports': restrictedImports() },
    },
    {
        // Tools that require a default export.
        files: ['vitest.config.ts'],
        rules: { 'no-restricted-syntax': 'off' },
    },
    {
        files: ['**/*.js'],
        extends: [tseslint.configs.disableTypeChecked],
        languageOptions: { globals: { process: 'readonly' } },
        rules: { 'no-restricted-syntax': 'off', '@typescript-eslint/naming-convention': 'off' },
    },
);
