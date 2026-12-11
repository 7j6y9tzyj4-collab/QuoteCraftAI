// ESLint for QuoteMaister (web + iOS wrapper sources). Run: npm run lint
import tseslint from "typescript-eslint";
import hooks from "eslint-plugin-react-hooks";
import nextPlugin from "@next/eslint-plugin-next";

export default tseslint.config(
  {ignores:["**/node_modules/**",".next/**","out/**","public/**","mobile/ios/**","mobile/android/**","ios/**","_to_delete/**","demo-site/app/v2/**","demo-site/.next/**","demo-site/out/**","**/*.min.*","next-env.d.ts"]},
  ...tseslint.configs.recommended,
  {
    plugins:{"react-hooks":hooks,"@next/next":nextPlugin},
    rules:{
      ...nextPlugin.configs["core-web-vitals"].rules,
      "@next/next/no-img-element":"warn",
      "@next/next/no-html-link-for-pages":"warn", // pre-existing full-reload links kept as they are (no behaviour change)
      "react-hooks/rules-of-hooks":"error",
      "react-hooks/exhaustive-deps":"warn",
      // codebase style: loose JSON from Supabase is typed as any on purpose
      "@typescript-eslint/no-explicit-any":"off",
      "@typescript-eslint/no-unused-expressions":"off",
      // pre-existing debt reported, not blocking (see docs/audit-followup)
      "@typescript-eslint/no-unused-vars":["warn",{argsIgnorePattern:"^_",varsIgnorePattern:"^_",caughtErrors:"none"}],
      "prefer-const":"warn",
    },
  },
  // Node config / build scripts use CommonJS
  {files:["**/*.js","**/*.cjs","scripts/**","mobile/*.config.*","*.config.*"],rules:{"@typescript-eslint/no-require-imports":"off"}},
);
