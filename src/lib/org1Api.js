import { createOrgApi } from './orgApiClient'

/** Read-only Organization 1 API. The browser sends only the Super Admin access token. */
export const org1Api = createOrgApi('org1', 'Organization 1')
