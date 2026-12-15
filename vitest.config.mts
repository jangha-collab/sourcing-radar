import { defineConfig } from "vitest/config";

// agent/ 는 별도 패키지(자체 node_modules)라 루트 시험에서는 빼고, agent 폴더에서 따로 돌린다.
export default defineConfig({ test: { exclude: ["**/node_modules/**", "agent/**"] } });
