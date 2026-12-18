import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import type { SessionState } from '@agent-pet/domain';
import type { BubbleRef } from '@agent-pet/application';
import type { OverlayLayout } from '../../../shared/overlay-layout.js';
import type { PetBridge } from '../../app/bridge/pet-store.js';
import { rectStyle } from '../../shared/rect-style.js';

import { motion, type MotionStyle } from 'motion/react';
import { GlassButton } from '../../shared/ui/Glass.js';
import { useReducedMotionPreference } from '../../shared/use-reduced-motion.js';
import { bubbleStatus } from './bubble-status.js';
import styles from './BubbleStack.module.css';
import { Icon } from '../../management/components/icons.js';

const MotionGlassButton = motion.create(GlassButton);
export function BubbleStack({ bridge, state, layout, hidden, reducedMotion = false, onOpen }: {
  bridge: PetBridge; state: SessionState; layout: OverlayLayout | null;
  hidden: boolean; reducedMotion?: boolean; onOpen: (session: BubbleRef) => Promise<void>;
}) {
  const [expanded, setExpanded] = useState(false);
  const hovered = useRef(false);
  const deck = useRef<HTMLDivElement>(null);
  const bubbles = [...state.bubbles].reverse();
  const present = !hidden && bubbles.length > 0;
  const wantExpanded = present && expanded;
  const [ack, setAck] = useState({ present: false, expanded: false });
  const systemReduced = useReducedMotionPreference();
  const reduced = reducedMotion || systemReduced;
  const shown = present && ack.present;
  const isExpanded = shown && wantExpanded && ack.expanded;
  // Grow/reveal only after Main has installed the hit policy. Shrink/removal
  // commits first; no AnimatePresence or visible exit nodes outlive that commit.
  useLayoutEffect(() => {
    let current = true;
    if (!present) setAck({ present: false, expanded: false });
    else if (!wantExpanded) setAck(value => ({ ...value, expanded: false }));
    void Promise.all([bridge.bubblesExpanded(wantExpanded), bridge.bubblesVisible(present)]).then(() => {
      if (current) setAck({ present, expanded: wantExpanded });
    }).catch(() => {
      if (!current) return;
      // This Promise callback is outside React's commit. Remove visible DOM
      // synchronously before releasing an already-installed native region.
      flushSync(() => setAck({ present: false, expanded: false }));
      void bridge.bubblesVisible(false).catch(() => {});
      void bridge.bubblesExpanded(false).catch(() => {});
    });
    return () => { current = false; };
  }, [bridge, present, wantExpanded]);
  useLayoutEffect(() => () => {
    void bridge.bubblesVisible(false).catch(() => {});
    void bridge.bubblesExpanded(false).catch(() => {});
  }, [bridge]);
  useEffect(() => { if (!present) { hovered.current = false; setExpanded(false); } }, [present]);
  const above = !layout || layout.bubbles.y < layout.pet.y;
  return <div className={`bubble-layer ${styles.layer}`} hidden={!shown} data-side={above ? 'above' : 'below'}
    style={{ ...rectStyle(layout?.bubbles),
      height: layout ? Math.min(layout.bubbles.height, isExpanded ? layout.bubbles.height : 88) : undefined,
      top: layout && above ? layout.bubbles.y + layout.bubbles.height - Math.min(layout.bubbles.height, isExpanded ? layout.bubbles.height : 88) : layout?.bubbles.y,
      justifyContent: above ? 'safe flex-end' : 'flex-start' }}>
    <motion.div ref={deck} initial={false}
      animate={reduced ? 'still' : !shown ? 'hidden' : isExpanded ? 'expanded' : 'collapsed'}
      variants={{ still: { opacity: 1 }, hidden: { opacity: 1 }, expanded: { opacity: [0.8, 1] }, collapsed: { opacity: [0.8, 1] } }}
      transition={{ duration: reduced ? 0 : 0.14 }} data-motion={reduced ? 'reduced' : 'opacity'}
      className={`bubble-deck ${styles.deck}${isExpanded ? ` is-expanded ${styles.expanded}` : ''}`} role="group"
      aria-label={`${bubbles.length} 个会话通知，${bubbles.filter(bubble => bubble.unread).length} 条未读，悬停或聚焦展开`}
      style={{ '--stack-height': `${(Math.min(3, bubbles.length) - 1) * 6 + 54}px` } as MotionStyle}
      onPointerEnter={() => { hovered.current = true; setExpanded(true); }}
      onPointerLeave={() => {
        hovered.current = false;
        if (!deck.current?.contains(document.activeElement)) setExpanded(false);
      }}
      onFocus={() => setExpanded(true)}
      onBlur={() => queueMicrotask(() => {
        if (deck.current && !hovered.current && !deck.current.contains(document.activeElement)) setExpanded(false);
      })}>
      {bubbles.map((bubble, index) => <MotionGlassButton material="panel" data-contrast="high" key={bubble.notificationId}
        initial={reduced ? false : { opacity: 0 }} animate={reduced ? 'still' : 'enter'}
        variants={{ still: { opacity: 1 }, enter: { opacity: [0, 1] } }} transition={{ duration: reduced ? 0 : 0.14 }}
        className={`session-bubble ${styles.bubble}`} data-status={bubble.status} type="button"
        style={{ '--depth': Math.min(index, 2), '--order': bubbles.length - index } as MotionStyle}
        data-stacked-hidden={index > 2}
        onClick={() => {
          const session = state.sessions[bubble.sessionId];
          if (session) void onOpen({ notificationId: bubble.notificationId, provider: session.provider, sessionId: session.sessionId });
        }}>
        <span className={styles.statusIcon} aria-hidden="true"><Icon name={bubbleStatus[bubble.status].icon} /></span><span className={styles.copy}><strong>{bubble.name}</strong><span>
          {bubble.unread && state.sessions[bubble.sessionId]?.submitted ? '已提交 · 上条未读' : bubbleStatus[bubble.status].label}
        </span></span>
      </MotionGlassButton>)}
    </motion.div>
  </div>;
}
