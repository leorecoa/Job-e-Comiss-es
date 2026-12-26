import { defineConfig } from 'vitest/config';

// Na CI, o relator do GitHub Actions publica cada teste que falha como
// anotação no PR, para a causa ficar visível sem abrir o log da execução.
export default defineConfig({
  test: {
    reporters: process.env.GITHUB_ACTIONS ? ['default', 'github-actions'] : ['default']
  }
});
