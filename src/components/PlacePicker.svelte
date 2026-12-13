<!--
  経路の出発地・目的地の入力。部屋番号・室名・建物名で探して選ぶ。
  選んだあとは名前を表示し、押すと選び直せる
-->
<script lang="ts">
  import { campus, names, searchIndex } from '../lib/data.ts';
  import { describeEndpoint } from '../lib/directions.ts';
  import { formatEndpoint, parseEndpoint } from '../lib/graph.ts';
  import { search, type SearchEntry, type SearchOutcome } from '../lib/search.ts';

  interface Props {
    /** "出発" または "到着" */
    label: string;
    /** 部屋 ID か "b:建物ID" */
    value?: string;
    onchange: (value: string | undefined) => void;
    placeholder?: string;
  }

  let { label, value, onchange, placeholder = '部屋番号・室名・建物名' }: Props = $props();

  const id = $props.id();
  let editing = $state(false);
  let query = $state('');
  let message = $state('');
  let input: HTMLInputElement | undefined = $state();

  const endpoint = $derived(parseEndpoint(value));
  const shown = $derived(endpoint ? describeEndpoint(endpoint, names) : undefined);
  const outcome: SearchOutcome = $derived(search(query, searchIndex, campus, 8));

  function entryValue(entry: SearchEntry): string {
    return entry.kind === 'room'
      ? formatEndpoint({ kind: 'room', room: entry.room.id })
      : formatEndpoint({ kind: 'building', building: entry.building.id });
  }

  function describeEntry(entry: SearchEntry): { title: string; sub: string } {
    if (entry.kind === 'building') return { title: entry.building.name, sub: '建物の入口まで' };
    return {
      title: [entry.room.number, entry.room.name].filter(Boolean).join(' '),
      sub: `${entry.building.name} ${entry.floorLabel}`,
    };
  }

  function choose(next: string) {
    editing = false;
    query = '';
    message = '';
    onchange(next);
  }

  async function startEditing() {
    editing = true;
    message = '';
    // 入力欄が描かれてから移す
    await Promise.resolve();
    input?.focus();
  }

  function onsubmit(e: SubmitEvent) {
    e.preventDefault();
    if (outcome.normalized === '') {
      message = '部屋番号か室名を入力してください。';
      return;
    }
    const only = outcome.results.length === 1 ? outcome.results[0].entry : undefined;
    const target = outcome.exact ?? only;
    if (target) choose(entryValue(target));
    else if (outcome.results.length === 0) message = notFound();
  }

  function notFound(): string {
    const { hint } = outcome;
    if (hint && !hint.hasData) {
      return `「${query.trim()}」は${hint.building.name}の部屋と思われますが、${hint.building.name}の中の地図データはまだありません。`;
    }
    return `「${query.trim()}」に一致する部屋は見つかりませんでした。`;
  }

  function onkeydown(e: KeyboardEvent) {
    if (e.key === 'Escape' && endpoint) {
      editing = false;
      query = '';
    }
  }
</script>

<div class="picker">
  <span class="label" id="{id}-label">{label}</span>
  {#if editing || !endpoint || !shown}
    <form {onsubmit} class="field">
      <input
        bind:this={input}
        bind:value={query}
        oninput={() => (message = '')}
        {onkeydown}
        type="search"
        enterkeyhint="search"
        autocomplete="off"
        {placeholder}
        aria-labelledby="{id}-label"
      />
      {#if editing && endpoint}
        <button type="button" class="cancel" onclick={() => (editing = false)}>戻す</button>
      {/if}
    </form>
  {:else}
    <button
      type="button"
      class="chosen"
      class:unknown={!shown.known}
      onclick={startEditing}
      aria-describedby="{id}-label"
    >
      <span class="title">{shown.title}</span>
      <span class="sub">{shown.sub}</span>
    </button>
    <button
      type="button"
      class="clear"
      aria-label="{label}を消す"
      onclick={() => {
        onchange(undefined);
        void startEditing();
      }}
    >
      ×
    </button>
  {/if}

  {#if (editing || !endpoint) && (message || (outcome.normalized && outcome.results.length > 0))}
    <div class="panel">
      {#if message}
        <p class="message" role="alert">{message}</p>
        {#if outcome.hint && !outcome.hint.hasData}
          {@const hint = outcome.hint}
          <button
            type="button"
            class="hint-button"
            onclick={() => choose(formatEndpoint({ kind: 'building', building: hint.building.id }))}
          >
            {hint.building.name}の入口を{label === '出発' ? '出発地' : '目的地'}にする
          </button>
        {/if}
      {:else}
        <ul aria-label="{label}の候補">
          {#each outcome.results as result (entryValue(result.entry))}
            {@const text = describeEntry(result.entry)}
            <li>
              <button type="button" onclick={() => choose(entryValue(result.entry))}>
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
  .picker {
    position: relative;
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .label {
    flex: none;
    width: 2.6em;
    font-size: 0.8rem;
    font-weight: 700;
    color: #444;
  }

  .field {
    flex: 1;
    display: flex;
    gap: 4px;
    min-width: 0;
  }

  input {
    flex: 1;
    min-width: 0;
    padding: 8px 10px;
    font-size: 1rem;
    border: 1px solid #aaa;
    border-radius: 8px;
  }

  .chosen {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: baseline;
    gap: 8px;
    padding: 8px 10px;
    border: 1px solid #9db7d6;
    border-radius: 8px;
    background: #eef4fb;
    text-align: left;
    font-size: 1rem;
    cursor: pointer;
    overflow: hidden;
  }

  .chosen.unknown {
    border-color: #d9a400;
    background: #fff8e1;
  }

  .title {
    font-weight: 700;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .sub {
    flex: none;
    font-size: 0.78rem;
    color: #555;
  }

  .clear,
  .cancel {
    flex: none;
    min-width: 36px;
    height: 36px;
    border: 1px solid #ccc;
    border-radius: 8px;
    background: #fff;
    cursor: pointer;
  }

  .panel {
    position: absolute;
    z-index: 20;
    top: calc(100% + 4px);
    left: 2.6em;
    right: 0;
    max-height: 50vh;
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
    justify-content: space-between;
    align-items: baseline;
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

  .message {
    margin: 0;
    padding: 10px 12px;
    font-size: 0.875rem;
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
