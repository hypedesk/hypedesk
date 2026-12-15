// SPDX-License-Identifier: AGPL-3.0-only
// Where the dashboard reaches the core: its origin and the fetch to use. Without a provider it is the
// page's own origin and the global fetch; tests provide a fake core.
import { createContext, useContext } from "react";

export interface CoreApi {
  base: string;
  fetch: typeof fetch;
}

const live: CoreApi = {
  get base() {
    return location.origin;
  },
  // Looked up on each call, so a stubbed global fetch is used.
  fetch: (input, init) => fetch(input, init),
};

export const CoreApiContext = createContext<CoreApi>(live);
export const useCoreApi = () => useContext(CoreApiContext);
