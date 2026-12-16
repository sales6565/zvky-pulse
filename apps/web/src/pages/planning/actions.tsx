/**
 * One place that wires the planning actions used across the Phase 4 screens: the day popover, the allocation
 * drawer, "Assign to project", Set day status, leave and holiday forms, and the success toast. After every
 * successful save the studio data is reloaded so every screen shows the same, current figures.
 */
import { useCallback, useState, type ReactNode } from 'react';
import { fmt, type Range } from '@pulse/core';
import { api } from '../../lib/api';
import { useToast } from '../../components/planning';
import { CellPopover, ConfirmWrite, type PopAt } from '../../components/schedule';
import { useStudio } from '../../data/studio';
import { AllocateDrawer, MapModal, type AllocateInit } from './AllocateDrawer';
import { HolidayModal, LeaveModal } from './LeaveModals';

type Open =
  | { k: 'alloc'; init: AllocateInit }
  | { k: 'map'; rid: string; range: Range }
  | { k: 'leave'; rid?: string; s?: string; id?: string }
  | { k: 'holiday'; d?: string }
  | { k: 'day'; rid: string; iso: string; status: 'training' | 'idle' }
  | null;

export function usePlanning(onAfterSave?: () => void) {
  const { calc, reload, R } = useStudio();
  const { toast, node: toastNode } = useToast();
  const [pop, setPop] = useState<PopAt | null>(null);
  const [open, setOpen] = useState<Open>(null);
  const done = useCallback(
    async (msg: string) => {
      setOpen(null);
      await reload();
      onAfterSave?.();
      toast(msg);
    },
    [reload, toast, onAfterSave],
  );
  const close = () => setOpen(null);
  const openCell = useCallback((rid: string, iso: string, el: HTMLElement) => {
    setPop({ rid, iso, rect: el.getBoundingClientRect() });
  }, []);
  const act = {
    edit: (rid: string, range: Range) => (
      setPop(null),
      setOpen({ k: 'alloc', init: { edit: { rid, range } } })
    ),
    map: (rid: string, range: Range) => (setPop(null), setOpen({ k: 'map', rid, range })),
    leave: (rid: string, s: string, id?: string) => (setPop(null), setOpen({ k: 'leave', rid, s, id })),
    daySet: (rid: string, iso: string, status: 'training' | 'idle') => (
      setPop(null),
      setOpen({ k: 'day', rid, iso, status })
    ),
    allocate: (rid: string, s: string) => (setPop(null), setOpen({ k: 'alloc', init: { rids: [rid], s } })),
  };
  let modal: ReactNode = null;
  if (open?.k === 'alloc')
    modal = <AllocateDrawer init={open.init} onClose={close} onSaved={(m) => void done(m)} />;
  else if (open?.k === 'map')
    modal = <MapModal rid={open.rid} range={open.range} onClose={close} onSaved={(m) => void done(m)} />;
  else if (open?.k === 'leave')
    modal = (
      <LeaveModal rid={open.rid} s={open.s} id={open.id} onClose={close} onSaved={(m) => void done(m)} />
    );
  else if (open?.k === 'holiday')
    modal = <HolidayModal d={open.d} onClose={close} onSaved={(m) => void done(m)} />;
  else if (open?.k === 'day') {
    const r = R(open.rid);
    const { rid, iso, status } = open;
    modal = r ? (
      <ConfirmWrite
        key={rid + iso + status}
        title={`Set ${fmt(iso)} to ${status}`}
        done={`${r.name}: ${fmt(iso)} set to ${status}`}
        run={(extra) =>
          api('POST', `/api/resources/${rid}/day-status`, {
            allocVersion: R(rid)!.allocVersion,
            date: iso,
            status,
            ...extra,
          })
        }
        onDone={(m) => void done(m)}
        onClose={close}
      />
    ) : null;
  }
  const node = (
    <>
      {pop && calc && <CellPopover c={calc} at={pop} onClose={() => setPop(null)} act={act} />}
      {modal}
      {toastNode}
    </>
  );
  return {
    node,
    openCell,
    allocate: (init: AllocateInit = {}) => setOpen({ k: 'alloc', init }),
    leave: (rid?: string, s?: string, id?: string) => setOpen({ k: 'leave', rid, s, id }),
    holiday: (d?: string) => setOpen({ k: 'holiday', d }),
    toast,
  };
}
