import { handleLiveSocRequest } from '../../src/server/liveSocApi';

export default {
  fetch(request: Request): Promise<Response> {
    return handleLiveSocRequest(request, 'alerts');
  },
};
