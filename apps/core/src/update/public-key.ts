// SPDX-License-Identifier: AGPL-3.0-only
// Public half of the release signing key (#226), SPKI PEM. Its private half is the
// UPDATE_SIGNING_KEY repo secret. Rotating it: docs/releasing.md.

export const UPDATE_PUBLIC_KEY: string = `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEA2rDM6xyYH0NjoHHa9jD+IUzGWZd0INQiqODRgU2UECI=
-----END PUBLIC KEY-----
`;
