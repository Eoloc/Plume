import js from '@eslint/js'
import prettier from 'eslint-config-prettier'
import globals from 'globals'
import tseslint from 'typescript-eslint'

export default tseslint.config(
  { ignores: ['out/', 'dist/', 'node_modules/'] },
  js.configs.recommended,
  ...tseslint.configs.strictTypeChecked,
  {
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname
      }
    }
  },
  // Les textes de l'interface suivent la typographie française (docs/DA.md,
  // « Le ton des textes ») : espaces insécables avant « : ; ? ! » et dans
  // « », chaînes et gabarits compris. Ailleurs, elles restent interdites.
  {
    rules: {
      'no-irregular-whitespace': ['error', { skipStrings: true, skipTemplates: true }]
    }
  },
  // Process principal, preload, config de build et scripts : environnement Node.
  {
    files: [
      'src/main/**/*.ts',
      'src/preload/**/*.ts',
      'electron.vite.config.ts',
      'scripts/**/*.mjs'
    ],
    languageOptions: { globals: globals.node }
  },
  // Interface : environnement navigateur.
  {
    files: ['src/renderer/**/*.ts'],
    languageOptions: { globals: globals.browser }
  },
  // Tests (npm test) : describe et test de node:test renvoient une promesse
  // que le lanceur attend lui-même.
  {
    files: ['src/**/*.test.ts'],
    rules: {
      '@typescript-eslint/no-floating-promises': [
        'error',
        {
          allowForKnownSafeCalls: [
            { from: 'package', package: 'node:test', name: ['describe', 'test'] }
          ]
        }
      ]
    }
  },
  // Fichiers JS de configuration : pas de vérification de types.
  {
    files: ['**/*.{js,mjs,cjs}'],
    extends: [tseslint.configs.disableTypeChecked]
  },
  // Désactive les règles de style qui feraient doublon avec Prettier (toujours en dernier).
  prettier
)
