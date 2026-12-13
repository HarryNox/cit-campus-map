import { mount } from 'svelte';
import Editor from './Editor.svelte';

const target = document.getElementById('app');
if (!target) {
  throw new Error('マウント先の #app が見つかりません');
}

export default mount(Editor, { target });
