import { useCallback, useEffect, useState } from 'react';
import { loadAdjustments, loadFeeItems, loadInfo, loadInstalments, loadKids, loadPayments, loadSnapshots, type Kid, type PayInfo, type PayRow } from './api';
import { balances, type Adjustment, type Balance, type FeeItem, type Part, type Snapshot } from './logic';

export interface FeeData { info: PayInfo | null; items: FeeItem[]; kids: Kid[]; pays: PayRow[]; currentPays: PayRow[]; rows: Balance[]; adjs: Adjustment[]; parts: Part[]; snaps: Snapshot[] }

export function useFeeData(schoolId: string) {
  const [data, setData] = useState<FeeData | null>(null);
  const reload = useCallback(async () => {
    const info = await loadInfo(schoolId);
    const items = info?.current_session && info.current_term ? await loadFeeItems(schoolId, info.current_session, info.current_term) : [];
    const [kids, pays, adjs, parts, snaps] = await Promise.all([loadKids(schoolId), loadPayments(schoolId),
      info?.current_session && info.current_term ? loadAdjustments(schoolId, info.current_session, info.current_term) : Promise.resolve([] as Adjustment[]),
      info?.current_session && info.current_term ? loadInstalments(schoolId, info.current_session, info.current_term) : Promise.resolve([] as Part[]),
      info?.current_session && info.current_term ? loadSnapshots(schoolId, info.current_session, info.current_term) : Promise.resolve([] as Snapshot[])]);
    const currentPays = pays.filter((p) => p.session === info?.current_session && p.term === info?.current_term);
    const rows = balances(kids.map((k) => ({ id: k.id, section: k.section })), items, currentPays, adjs, snaps);
    setData({ info, items, kids, pays, currentPays, rows, adjs, parts, snaps });
  }, [schoolId]);
  useEffect(() => { reload(); }, [reload]);
  return { data, reload };
}
