<!-- 部屋番号・室名・建物名の検索。候補を選ぶか Enter で開く -->
<script lang="ts">
  import { campus, searchIndex } from '../lib/data.ts';
  import { search, type RoomEntry, type SearchEntry, type SearchOutcome } from '../lib/search.ts';
  import type { CampusBuilding } from '../lib/types.ts';

  interface Props {
    onopenroom: (entry: RoomEntry) => void;
    onopenbuilding: (building: CampusBuilding, floorId?: string) => void;
  }

  let { onopenroom, onopenbuilding }: Props = $props();

  let query = $state('');
  let open = $state(false);
  /** Enter で確定したあとに出す案内 */
  let message = $state('');
  let input: HTMLInputElement | undefined = $state();

  const outcome: SearchOutcome = $derived(search(query, searchIndex, campus));

  function choose(entry: SearchEntry) {
    open = false;
    message = '';
    input?.blur();
    if (entry.kind === 'room') onopenroom(entry);
    else onopenbuilding(entry.building);
  }

  function notFoundMessage(): string {
    const { hint } = outcome;
    if (hint && !hint.hasData) {
      const floor = hint.building.floors.find((f) => f.id === hint.floorId);
      return `「${query.trim()}」は ${hint.building.name}${floor ? ` ${floor.label}` : ''}の部屋と思われますが、${hint.building.name}の部屋のデータはまだありません。`;
    }
    if (hint) return `${hint.building.name}に「${query.trim()}」という部屋は見つかりませんでした。`;
    return `「${query.trim()}」に一致する部屋は見つかりませんでした。部屋番号（例: 5301）か室名で探してください。`;
  }

  function onsubmit(e: SubmitEvent) {
    e.preventDefault();
    if (outcome.normalized === '') {
      message = '部屋番号か室名を入力してください。';
      open = true;
      return;
    }
    const only = outcome.results.length === 1 ? outcome.results[0].entry : undefined;
    const target = outcome.exact ?? only;
    if (target) {
      choose(target);
    } else if (outcome.results.length === 0) {
      message = notFoundMessage();
      open = true;
    } else {
      message = '';
      open = true;
    }
  }

  function oninput() {
    message = '';
    open = true;
  }

  function onkeydown(e: KeyboardEvent) {
    if (e.key === 'Escape') open = false;
  }

  function onfocusout(e: FocusEvent) {
    const next = e.relatedTarget as Node | null;
    if (!next || !(e.currentTarget as HTMLElement).contains(next)) open = false;
  }

  function describe(entry: SearchEntry): { title: string; sub: string } {
    if (entry.kind === 'building') {
      return { title: entry.building.name, sub: entry.building.description ?? '建物' };
    }
    const { room } = entry;
    return {
      title: [room.number, room.name].filter(Boolean).join(' '),
      sub: `${entry.building.name} ${entry.floorLabel}`,
    };
  }
</script>

<div class="search" role="search" {onfocusout}>
  <form {onsubmit}>
    <input
      bind:this={input}
      bind:value={query}
      {oninput}
      {onkeydown}
      onfocus={() => (open = query.trim() !== '')}
      type="search"
      inputmode="search"
      enterkeyhint="search"
      autocomplete="off"
      placeholder="部屋番号・室名（例: 5301）"
      aria-label="部屋番号・室名で検索"
      aria-controls="search-results"
    />
    <button type="submit">検索</button>
  </form>

  {#if open && (message || (outcome.normalized && outcome.results.length > 0))}
    <div class="panel" id="search-results">
      {#if message}
        <p class="message" role="alert">{message}</p>
        {#if outcome.hint && !outcome.hint.hasData}
          {@const hint = outcome.hint}
          <button
            type="button"
            class="hint-button"
            onclick={() => {
              open = false;
              onopenbuilding(hint.building, hint.floorId);
            }}
          >
            {hint.building.name}を開く
          </button>
        {/if}
      {:else}
        <ul aria-label="検索結果">
          {#each outcome.results as result (result.entry.kind + (result.entry.kind === 'room' ? result.entry.room.id : result.entry.building.id))}
            {@const text = describe(result.entry)}
            <li>
              <button type="button" onclick={() => choose(result.entry)}>
                <span class="title">{text.title}</span>
                <span class="sub">{text.sub}</span>
              </button>
            </li>
          {/each}
        </ul>
      {/if}
    </div>
  {/if}
</div>

<style>
  .search {
    position: relative;
  }

  form {
    display: flex;
    gap: 6px;
  }

  input {
    flex: 1;
    min-width: 0;
    padding: 9px 10px;
    font-size: 1rem;
    border: 1px solid #aaa;
    border-radius: 8px;
  }

  form button {
    flex: none;
    padding: 0 14px;
    font-size: 0.95rem;
    border: none;
    border-radius: 8px;
    background: #1f5fa8;
    color: #fff;
    cursor: pointer;
  }

  .panel {
    position: absolute;
    z-index: 10;
    top: calc(100% + 4px);
    left: 0;
    right: 0;
    max-height: 60vh;
    overflow-y: auto;
    background: #fff;
    border: 1px solid #bbb;
    border-radius: 8px;
    box-shadow: 0 4px 16px rgb(0 0 0 / 18%);
  }

  ul {
    list-style: none;
    margin: 0;
    padding: 0;
  }

  li + li {
    border-top: 1px solid #eee;
  }

  li button {
    display: flex;
    width: 100%;
    align-items: baseline;
    justify-content: space-between;
    gap: 8px;
    padding: 10px 12px;
    border: none;
    background: none;
    text-align: left;
    font-size: 0.95rem;
    cursor: pointer;
  }

  li button:hover,
  li button:focus-visible {
    background: #eef4fb;
  }

  .title {
    font-weight: 600;
  }

  .sub {
    flex: none;
    font-size: 0.8rem;
    color: #555;
  }

  .message {
    margin: 0;
    padding: 12px;
    font-size: 0.9rem;
    line-height: 1.6;
  }

  .hint-button {
    margin: 0 12px 12px;
    padding: 8px 12px;
    border: 1px solid #1f5fa8;
    border-radius: 6px;
    background: #fff;
    color: #1f5fa8;
    cursor: pointer;
  }
</style>
