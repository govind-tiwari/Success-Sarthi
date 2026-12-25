import firebaseRulesPlugin from '@firebase/eslint-plugin-security-rules';

export default [
  {
    ignores: ['dist/**/*', 'node_modules/**/*', 'nextjs-pwa-blueprint/**/*', 'amplify/**/*'],
  },
  firebaseRulesPlugin.configs['flat/recommended'],
];
