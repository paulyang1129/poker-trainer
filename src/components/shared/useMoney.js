// A formatter for table amounts that redraws when Settings → Amounts in big
// blinds or the open table's big blind changes (ui/tableMoney.js).
import { useSyncExternalStore } from 'react';
import { fmtTable, subscribeTableMoney, tableMoneyVersion } from '../../ui/tableMoney';

export default function useMoney() {
  useSyncExternalStore(subscribeTableMoney, tableMoneyVersion, tableMoneyVersion);
  return fmtTable;
}
