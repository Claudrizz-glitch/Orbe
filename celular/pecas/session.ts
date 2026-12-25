/** No celular quem confere o acesso é o servidor do aplicativo, antes de o pedido chegar aqui. Não há senha. */
export const SESSION_COOKIE = 'orbe_session';
export const hasValidSession = async () => true;
export const destroySession = async () => {};
