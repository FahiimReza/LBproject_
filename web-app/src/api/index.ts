import { mockApi } from './mock/mockApi';
import type { Api } from './types';

/**
 * The single place the UI gets its data from: the in-app mock (state lives in localStorage and is shared between
 * browser tabs, so the customer, worker and owner apps can be driven side by side).
 * Nothing outside src/api should import from ./mock.
 */
export const isMock = true;
export const api: Api = mockApi;
export * from './types';
