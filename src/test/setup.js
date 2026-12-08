import '@testing-library/jest-dom/vitest'

// jsdom has no ResizeObserver, which the chart library needs to measure itself.
globalThis.ResizeObserver = globalThis.ResizeObserver || class { observe() {} unobserve() {} disconnect() {} }
