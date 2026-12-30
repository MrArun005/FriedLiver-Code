import { useEffect, useMemo, useRef, useState } from 'react';
import {
  IMAGE_SOURCES,
  SOURCE_LABEL,
  UNDO_SECONDS,
  bytesText,
  collectGallery,
  doneScope,
  filterGallery,
  sourceCounts,
  type GalleryChat,
  type GalleryImage,
  type ImageSource,
  type ImageStoreInfo,
  type OutsideImages,
} from '../shared/gallery';
import type { AppState } from '../shared/model';
import { ago } from '../shared/view';
import { Glyph, Icon, send, useNearScreen, usePersisted, useTabStrip } from './common';
import { Viewer, useSrc } from './viewer';
import { AgentMark, Button, FilterPill, IconButton, Progress, Tab, Toast, ToastRegion } from './ui';

const MAC = typeof navigator !== 'undefined' && /Mac/.test(navigator.platform);
/** Done looking's key: Shift+Cmd+Backspace (Ctrl on Windows and Linux). */
const DONE_KEY = '⇧⌘⌫';


interface Props {
  state: AppState;
  outside: readonly OutsideImages[];
  now: number;
  /** The Agent Manager's own search box; the side view draws its own. */
  query?: string;
  /** The host's copies: space used, pinned and hidden images. */
  store?: ImageStoreInfo;
}

/**
 * Every image an agent read, took or made, and every image you attached: a tab
 * per chat that has any (All first), filters by how it came, a search, a grid of
 * thumbnails loaded as they near the screen, and a large preview.
 */
export function Gallery({ state, outside, now, query: outerQuery, store }: Props) {
  const { images, chats } = useMemo(() => {
    // Images you were done looking at are gone from every tab.
    const hidden = new Set(store?.hidden);
    const all = collectGallery(state, outside);
    if (!hidden.size) return all;
    const images = all.images.filter((i) => !hidden.has(i.key));
    const left = new Map<string, number>();
    for (const i of images) left.set(i.chatId, (left.get(i.chatId) ?? 0) + 1);
    return { images, chats: all.chats.flatMap((c) => (left.get(c.id) ? [{ ...c, count: left.get(c.id)! }] : [])) };
  }, [state, outside, store?.hidden]);
  const pinned = useMemo(() => new Set(store?.pinned), [store?.pinned]);
  const [savedTab, setTab] = usePersisted<string>('imagesTab', '');
  const [sources, setSources] = usePersisted<ImageSource[]>('imagesSources', []);
  const [ownQuery, setQuery] = useState('');
  const query = outerQuery ?? ownQuery;
  // A tab whose chat has no image any more (closed, rewound) falls back to All.
  const tab = chats.some((c) => c.id === savedTab) ? savedTab : '';
  const shown = useMemo(() => filterGallery(images, chats, { tab: tab || undefined, sources, query }), [images, chats, tab, sources, query]);
  const counts = useMemo(() => sourceCounts(images, tab || undefined), [images, tab]);
  const chatOf = useMemo(() => new Map(chats.map((c) => [c.id, c])), [chats]);
  const [openKey, setOpenKey] = useState<string>();
  const at = openKey ? shown.findIndex((i) => i.key === openKey) : -1;

  const strip = useRef<HTMLDivElement>(null);
  const { over } = useTabStrip(strip, chats.length, tab);
  const toggle = (s: ImageSource) => setSources(sources.includes(s) ? sources.filter((x) => x !== s) : [...sources, s]);

  // Done looking: this tab's images (every image on All) hide now; their copies and temp files go when the undo time ends.
  const scope = doneScope(images, pinned, tab || undefined).length;
  const [toast, setToast] = useState<{ n: number; id: number; chat?: string }>();
  const undone = useRef(false);
  const done = () => {
    if (!scope) return;
    undone.current = false;
    send({ type: 'imagesDone', ...(tab ? { chatId: tab } : {}) });
    setToast({ n: scope, id: Date.now(), chat: tab ? chatOf.get(tab)?.title : undefined });
  };
  const undo = () => {
    undone.current = true;
    send({ type: 'imagesUndo' });
  };
  const keys = useRef({ done, undo, toast });
  keys.current = { done, undo, toast };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = MAC ? e.metaKey : e.ctrlKey;
      if (mod && e.shiftKey && e.key === 'Backspace') {
        e.preventDefault();
        keys.current.done();
      } else if (mod && !e.shiftKey && e.key.toLowerCase() === 'z' && keys.current.toast && !(e.target as HTMLElement | null)?.closest?.('input, textarea')) {
        e.preventDefault();
        keys.current.undo();
        setToast(undefined);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);
  const toasts = toast && (
    <ToastRegion>
      <Toast
        key={toast.id}
        tone="success"
        title={`Done looking at ${toast.n} image${toast.n === 1 ? '' : 's'}`}
        text={`${toast.chat ? `From “${toast.chat}”. ` : ''}Their copies and temp files go when this closes. Pinned images stay.`}
        action={{ label: `Undo (${MAC ? '⌘Z' : 'Ctrl+Z'})`, run: undo }}
        seconds={UNDO_SECONDS}
        onClose={() => {
          if (!undone.current) send({ type: 'imagesCommit' });
          setToast(undefined);
        }}
      />
    </ToastRegion>
  );

  if (!images.length) {
    return (
      <div className="gallery">
        <div className="gallery-empty">
          <h2>{store?.hidden.length ? 'All done' : 'No images yet'}</h2>
          <p>Screenshots and image files agents read or make, and images you attach, show up here, by chat.</p>
        </div>
        {toasts}
      </div>
    );
  }
  const tabs: (GalleryChat | null)[] = [null, ...chats];
  return (
    <div className="gallery">
      <div className="gallery-tabs tabs" ref={strip} role="tablist" aria-label="Chats with images" data-overflow={over ? '' : undefined}>
        {tabs.map((c, n) => {
          const id = c?.id ?? '';
          const selected = id === tab;
          return (
            <Tab
              key={id || 'all'}
              selected={selected}
              tabIndex={selected ? 0 : -1}
                title={c ? `${c.title}: ${c.count} image${c.count === 1 ? '' : 's'}` : `Every chat: ${images.length} images`}
                onSelect={() => setTab(id)}
                onKeyDown={(e) => {
                  if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
                  e.preventDefault();
                  const next = (n + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length;
                  setTab(tabs[next]?.id ?? '');
                  (strip.current?.children[next]?.firstElementChild as HTMLElement | null)?.focus();
                }}
              >
                {c ? <AgentMark agent={c.agent} /> : <Icon name="grid" size={14} />}
                <span className="fl-tab__label tab-title">{c ? c.title : 'All'}</span>
                <span className="fl-count tab-count">{c ? c.count : images.length}</span>
            </Tab>
          );
        })}
      </div>
      <div className="gallery-bar">
        <div className="gallery-filters" role="group" aria-label="Show images that were">
          {IMAGE_SOURCES.filter((s) => counts[s] || sources.includes(s)).map((s) => (
            <FilterPill key={s} size="md" className="filter-chip" pressed={sources.includes(s)} onPress={() => toggle(s)}>
              {SOURCE_LABEL[s]} <span className="fl-pill__sub filter-count">{counts[s]}</span>
            </FilterPill>
          ))}
        </div>
        {outerQuery === undefined && (
          <label className="search gallery-search">
            <Icon name="search" />
            <input type="search" value={ownQuery} placeholder="Search images" aria-label="Search images" onInput={(e) => setQuery(e.currentTarget.value)} />
          </label>
        )}
        <div className="gallery-store">
          {store && (
            <span className="gallery-used" title="FriedLiver keeps one copy of each image, so it still shows after its temp file is gone. Unpinned copies past the limit or older than the keep time are removed (Settings: FriedLiver › Images).">
              <span className="gallery-used-text">
                {bytesText(store.used)} of {bytesText(store.cap)}
              </span>
              <Progress value={Math.min(store.used, store.cap)} max={store.cap} label="Space the image copies use" />
            </span>
          )}
          <Button
            size="sm"
            icon="check"
            kbd={DONE_KEY}
            disabled={!scope}
            title={tab ? `Done with this chat's ${scope} unpinned image${scope === 1 ? '' : 's'}: hide them and remove their copies and temp files` : `Done with all ${scope} unpinned images: hide them and remove their copies and temp files`}
            onClick={done}
          >
            Done looking
          </Button>
        </div>
      </div>
      {shown.length ? (
        <ul className="gallery-grid" aria-label={`${shown.length} image${shown.length === 1 ? '' : 's'}`}>
          {shown.map((img) => (
            <Card
              key={img.key}
              img={img}
              chat={tab ? undefined : chatOf.get(img.chatId)}
              state={state}
              now={now}
              pinned={pinned.has(img.key)}
              onOpen={() => setOpenKey(img.key)}
            />
          ))}
        </ul>
      ) : (
        <div className="gallery-empty">
          <p>No image matches{query ? ` “${query}”` : ''}{sources.length ? ` in ${sources.map((s) => SOURCE_LABEL[s]).join(', ')}` : ''}.</p>
        </div>
      )}
      {at >= 0 && (
        <Viewer
          images={shown}
          start={at}
          state={state}
          now={now}
          chatOf={(id) => chatOf.get(id)}
          onClose={(key) => {
            setOpenKey(undefined);
            requestAnimationFrame(() => [...document.querySelectorAll<HTMLElement>('.gallery-card')].find((el) => el.dataset.key === key)?.focus());
          }}
        />
      )}
      {toasts}
    </div>
  );
}

function Card({ img, chat, state, now, pinned, onOpen }: { img: GalleryImage; chat?: GalleryChat; state: AppState; now: number; pinned: boolean; onOpen(): void }) {
  const ref = useRef<HTMLLIElement>(null);
  const near = useNearScreen(ref);
  const src = useSrc(img, state, 'imageThumb', near);
  return (
    <li ref={ref} className="gallery-item">
      <button type="button" className="gallery-card" data-key={img.key} title={img.path ?? img.title} onClick={onOpen}>
        <span className="gallery-thumb" data-state={src ? 'ready' : src === null ? 'name' : 'wait'}>
          {src ? <img src={src} alt="" onLoad={fit} /> : src === null ? <span className="gallery-ext">{extension(img)}</span> : null}
        </span>
        <span className="gallery-title">{img.title}</span>
        {chat && (
          <span className="gallery-chat">
            <Glyph agent={chat.agent} size="sm" />
            <span className="gallery-chat-title">{chat.title}</span>
          </span>
        )}
        <span className="gallery-meta">
          <span>{SOURCE_LABEL[img.source]}</span>
          <span className="gallery-time">{ago(img.at, now)}</span>
        </span>
      </button>
      <IconButton
        icon="star"
        size="sm"
        muted={!pinned}
        className="gallery-pin"
        aria-pressed={pinned}
        label={pinned ? 'Unpin' : 'Pin: Done looking and the storage limit keep it'}
        onClick={() => send({ type: 'imagePin', key: img.key, pinned: !pinned })}
      />
    </li>
  );
}

/** A strip (a tab bar, a toolbar) or an image smaller than its card shows whole, not cropped and blown up. */
function fit(e: React.SyntheticEvent) {
  const i = e.currentTarget as HTMLImageElement;
  const ratio = i.naturalWidth / Math.max(1, i.naturalHeight);
  const small = i.naturalWidth < i.clientWidth && i.naturalHeight < i.clientHeight;
  if (ratio > 2.4 || ratio < 0.5 || small) i.dataset.fit = 'whole';
}

const extension = (img: GalleryImage) => (img.path?.split('.').pop() ?? 'image').toUpperCase();
