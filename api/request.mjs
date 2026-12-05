import { handleRequest } from '../lib/request.mjs';
import { saveLead } from '../lib/storage.mjs';

export default { fetch: request => handleRequest(request, { saveLead }) };
