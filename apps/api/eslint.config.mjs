import js from "@eslint/js";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["dist/**", "src/generated/**"] },
  js.configs.recommended,
  tseslint.configs.recommended,
  {
    // API tests run on Node and use its built-in fetch.
    files: ["test/**/*.mjs"],
    languageOptions: {
      globals: { fetch: "readonly", console: "readonly", crypto: "readonly" },
    },
  },
  {
    // Maintenance scripts: plain CommonJS run with node.
    files: ["scripts/**/*.js"],
    languageOptions: {
      sourceType: "commonjs",
      globals: {
        require: "readonly",
        module: "writable",
        __dirname: "readonly",
        process: "readonly",
        console: "readonly",
      },
    },
    rules: { "@typescript-eslint/no-require-imports": "off" },
  },
);
