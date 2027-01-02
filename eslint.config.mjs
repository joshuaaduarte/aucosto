import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    rules: {
      // Allow leading-underscore args/vars as "intentionally unused"
      // (placeholder params that document future intent).
      "@typescript-eslint/no-unused-vars": [
        "warn",
        {
          argsIgnorePattern: "^_",
          varsIgnorePattern: "^_",
          caughtErrorsIgnorePattern: "^_",
        },
      ],
    },
  },
  {
    // Links in the app don't load pages ahead of a tap (src/components/app-link.tsx says why).
    files: ["src/app/app/**", "src/components/**", "src/lib/**"],
    ignores: ["src/components/app-link.tsx"],
    rules: {
      "no-restricted-imports": ["error", { paths: [{ name: "next/link", message: 'Use "@/components/app-link".' }] }],
    },
  },
  globalIgnores([
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    "src/generated/**",
    "prisma/migrations/**",
  ]),
]);

export default eslintConfig;
