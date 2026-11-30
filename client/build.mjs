// Client build for Vercel: bundles the React app with Bun's bundler and
// compiles Tailwind CSS (v4 CLI) into public/theme.css. Output goes to
// public/ so Vercel serves it statically; api/ stays as serverless functions.
import { $ } from "bun";

await $`bun x tailwindcss -i ./client/src/theme.css -o ./public/theme.css --minify`;

await Bun.build({
  entrypoints: ["./client/src/main.tsx"],
  outdir: "./public",
  target: "browser",
  minify: true,
  sourcemap: "none",
  naming: "main.js",
  define: {
    "process.env.NODE_ENV": JSON.stringify("production"),
  },
});

await $`cp ./client/index.html ./public/index.html`;

console.log("Client build done -> public/");
