import { createOrgApi } from './orgApiClient'

/** Read-only Organization 2 (P Retail Clothing) API. Only the Super Admin access token is sent. */
export const org2Api = createOrgApi('org2', 'Clothing organization')
