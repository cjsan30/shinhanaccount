import '@testing-library/jest-dom/vitest';import { configure } from '@testing-library/react';

// Screens such as the report and data management load as lazy chunks. The first load in a
// worker can pass the default 1 s wait for findBy*/waitFor when the full suite shares the CPU
// with other work (a push runs lint, tests and build). Waiting longer changes no expectation.
configure({ asyncUtilTimeout: 5000 });
