import { createOrgApi } from './orgApiClient'

/** Read-only Organization 3 (Furniture) API. Only the Super Admin access token is sent by the browser. */
export const org3Api = createOrgApi('org3', 'Furniture organization')
