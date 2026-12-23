import { handleVercelLiveSoc } from '../../src/server/vercelLiveSocHandler.js';

export default async function handler(
  req: Parameters<typeof handleVercelLiveSoc>[0],
  res: Parameters<typeof handleVercelLiveSoc>[1]
): Promise<void> {
  await handleVercelLiveSoc(req, res, 'alerts');
}
