import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  IMAGE_SOURCES,
  SOURCE_LABEL,
  UNDO_SECONDS,
  bytesText,
  collectGallery,
  doneScope,
  filterGallery,
  sourceCounts,
  type GalleryImage,
  type ImageSource,
  type ImageStoreInfo,
  type OutsideImages,
} from '../shared/gallery';
import { age, type AppState } from '../shared/model';
import { Icon, Popover, isTyping, send, useNearScreen, usePersisted } from './common';
import { Viewer, useSrc } from './viewer';
import { HeadSearch, PageHead, PageTabs, focusSearch } from './page';
import { Button, IconButton, MenuItem, MenuSep, MenuTitle, Progress, Toast, ToastRegion, keyText } from './ui';

const MAC = typeof navigator !== 'undefined' && /Mac/.test(navigator.platform);
/** Done looking's key: Shift+Cmd+Backspace (Ctrl on Windows and Linux). */
const DONE_KEY = '⇧⌘⌫';

interface Props {
  state: AppState;
  outside: readonly OutsideImages[];
  now: number;
  /** The way to the other pages, from the window it is in. */
  tabs?: ReactNode;
  /** The host's copies: space used, pinned and hidden images. */
  store?: ImageStoreInfo;
}

/**
 * Every image an agent read, took or made, and every image you attached, under the task it came from, newest first:
 * one filter (a task, how it came), a search, thumbnails loaded as they near the screen, and a large preview.
 */
export function Gallery({ state, outside, now, tabs, store }: Props) {
  const { images, chats } = useMemo(() => {
    // Images you were done looking at are gone from every tab.
    const hidden = new Set(store?.hidden);
    const all = collectGallery(state, outside);
    if (!hidden.size) return all;
    const images = all.images.filter((i) => !hidden.has(i.key));
    const left = new Map<string, number>();
    for (const i of images) left.set(i.chatId, (left.get(i.chatId) ?? 0) + 1);
    return {
      images,
      chats: all.chats.flatMap((c) => (left.get(c.id) ? [{ ...c, count: left.get(c.id)! }] : [])),
    };
  }, [state, outside, store?.hidden]);
  const pinned = useMemo(() => new Set(store?.pinned), [store?.pinned]);
  const [savedTab, setTab] = usePersisted<string>('imagesTab', '');
  const [sources, setSources] = usePersisted<ImageSource[]>('imagesSources', []);
  const [query, setQuery] = useState('');
  // A pick whose chat has no image any more (closed, rewound) falls back to every task.
  const tab = chats.some((c) => c.id === savedTab) ? savedTab : '';
  // By task, so the preview's arrows go in the order on screen.
  const shown = useMemo(() => {
    const found = filterGallery(images, chats, {
      tab: tab || undefined,
      sources,
      query,
    });
    return chats.flatMap((c) => found.filter((i) => i.chatId === c.id));
  }, [images, chats, tab, sources, query]);
  const counts = useMemo(() => sourceCounts(images, tab || undefined), [images, tab]);
  const chatOf = useMemo(() => new Map(chats.map((c) => [c.id, c])), [chats]);
  const [openKey, setOpenKey] = useState<string>();
  const at = openKey ? shown.findIndex((i) => i.key === openKey) : -1;

  const toggle = (s: ImageSource) => setSources(sources.includes(s) ? sources.filter((x) => x !== s) : [...sources, s]);

  // Done looking: this task's images (every image on Every task) hide now; their copies and temp files go when the undo time ends.
  const scope = doneScope(images, pinned, tab || undefined).length;
  const [toast, setToast] = useState<{
    n: number;
    id: number;
    chat?: string;
  }>();
  const undone = useRef(false);
  const done = () => {
    if (!scope) return;
    undone.current = false;
    send({ type: 'imagesDone', ...(tab ? { chatId: tab } : {}) });
    setToast({
      n: scope,
      id: Date.now(),
      chat: tab ? chatOf.get(tab)?.title : undefined,
    });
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
      } else if (e.key === '/' && !isTyping(e.target) && !document.querySelector('[role="dialog"]')) {
        e.preventDefault();
        focusSearch();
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

  const groups = chats.map((c) => ({ chat: c, images: shown.filter((i) => i.chatId === c.id) })).filter((g) => g.images.length);
  const filter = tab ? chatOf.get(tab)!.title : sources.length ? sources.map((s) => SOURCE_LABEL[s]).join(', ') : 'Every task';
  return (
    <main className="page gallery">
      <PageHead tabs={tabs ?? <PageTabs at="images" />}>
        {images.length > 0 && (
          <>
            <Popover
              label="Which images"
              title={`Showing: ${filter}`}
              align="end"
              buttonClass="fl-btn fl-btn--quiet gallery-filter"
              trigger={
                <>
                  <span className="ellipsis">{filter}</span>
                  <Icon name="chevronDown" />
                </>
              }
            >
              {(close) => (
                <>
                  <MenuItem label="Every task" end={images.length} checked={!tab} onSelect={() => (close(), setTab(''))} />
                  <div className="pop-scroll">
                    {chats.map((c) => (
                      <MenuItem key={c.id} value={c.id} label={c.title} end={c.count} checked={tab === c.id} onSelect={() => (close(), setTab(c.id))} />
                    ))}
                  </div>
                  <MenuSep />
                  <MenuTitle>Only images that were</MenuTitle>
                  {IMAGE_SOURCES.filter((s) => counts[s] || sources.includes(s)).map((s) => (
                    <MenuItem key={s} value={s} label={SOURCE_LABEL[s]} end={counts[s]} checked={sources.includes(s)} onSelect={() => toggle(s)} />
                  ))}
                  <MenuSep />
                  <MenuItem
                    label="Done looking"
                    kbd={keyText(DONE_KEY)}
                    disabled={!scope}
                    title={`Hides ${tab ? 'this task’s' : 'all'} ${scope} unpinned image${scope === 1 ? '' : 's'} and removes their copies and temp files`}
                    onSelect={() => (close(), done())}
                  />
                  {store && (
                    <div
                      className="menu-fact gallery-used"
                      title="FriedLiver keeps one copy of each image, so it still shows after its temp file is gone. Unpinned copies past the limit or older than the keep time are removed (Settings: FriedLiver › Images)."
                    >
                      {bytesText(store.used)} of {bytesText(store.cap)} used
                      <Progress value={Math.min(store.used, store.cap)} max={store.cap} label="Space the image copies use" />
                    </div>
                  )}
                </>
              )}
            </Popover>
            <HeadSearch value={query} onInput={setQuery} label="Search images" />
          </>
        )}
      </PageHead>
      <div className="page-body gallery-body">
        {groups.map((g) => (
          <section key={g.chat.id} className="page-group" aria-label={g.chat.title}>
            <header>
              <h2>{g.chat.title}</h2>
            </header>
            <ul className="gallery-grid">
              {g.images.map((img) => (
                <Card key={img.key} img={img} state={state} now={now} pinned={pinned.has(img.key)} onOpen={() => setOpenKey(img.key)} />
              ))}
            </ul>
          </section>
        ))}
        {!images.length && (
          <div className="page-empty">
            <h2>{store?.hidden.length ? 'All done' : 'No images yet'}</h2>
            <p>Screenshots and image files agents read or make, and images you attach, show up here, by task.</p>
          </div>
        )}
        {images.length > 0 && !shown.length && (
          <div className="page-empty">
            <p>
              No image matches{query ? ` “${query}”` : ''}
              {sources.length ? ` in ${sources.map((s) => SOURCE_LABEL[s]).join(', ')}` : ''}.
            </p>
            {(tab || sources.length > 0) && (
              <Button variant="link" muted onClick={() => (setTab(''), setSources([]))}>
                Show every image
              </Button>
            )}
          </div>
        )}
      </div>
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
    </main>
  );
}

function Card({ img, state, now, pinned, onOpen }: { img: GalleryImage; state: AppState; now: number; pinned: boolean; onOpen(): void }) {
  const ref = useRef<HTMLLIElement>(null);
  const near = useNearScreen(ref);
  const src = useSrc(img, state, 'imageThumb', near);
  return (
    <li ref={ref} className="gallery-item">
      <button type="button" className="gallery-card" data-key={img.key} title={`${img.path ?? img.title}\n${SOURCE_LABEL[img.source]}`} onClick={onOpen}>
        <span className="gallery-thumb" data-state={src ? 'ready' : src === null ? 'name' : 'wait'}>
          {src ? <img src={src} alt="" onLoad={fit} /> : src === null ? <span className="gallery-ext">{extension(img)}</span> : null}
        </span>
        <span className="gallery-title">{img.title}</span>
        <time className="gallery-time">{age(img.at, now)}</time>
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
