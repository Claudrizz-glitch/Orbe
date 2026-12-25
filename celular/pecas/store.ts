import type { Store } from '../../src/lib/server/store/types';
import { sqliteStore } from '../sqlite';
export type { Store, Table, Row, Filter, Query } from '../../src/lib/server/store/types';
export const store = (): Store => sqliteStore;
export async function persist() { /* cada gravação já vai para o disco */ }
