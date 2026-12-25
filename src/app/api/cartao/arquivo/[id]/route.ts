import { protectedRoute } from '@/lib/server/api';
import { entregar } from '@/lib/server/cartao';

type Ctx = { params: Promise<{ id: string }> };

/** Um arquivo do cartão. ?download=1 baixa em vez de abrir. */
export const GET = protectedRoute<Ctx>(async (req, { params }) =>
  entregar((await params).id, req.headers.get('range'), req.nextUrl.searchParams.has('download')));
