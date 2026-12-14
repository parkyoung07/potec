import { templates, aiStyles } from './catalog.js';
import { byId, element } from './ui.js';

const feature = (href, title, text, mark) => {
  const card = element('a');
  card.className = 'feature';
  card.href = href;
  const badge = element('span', mark);
  badge.className = 'feature-mark';
  card.append(badge, element('strong', title), element('span', text));
  return card;
};

for (const [key, style] of Object.entries(aiStyles)) {
  if (key === 'original') continue;
  byId('ai-features').append(feature(`/ai?style=${key}`, style.name,
    style.description + (style.templates ? ' (장수사진)' : ''), '✦'));
}

for (const [key, [name, min, max, description]] of Object.entries(templates)) {
  byId('home-templates').append(feature(`/order?template=${key}`, name,
    `${min === max ? min : `${min}~${max}`}장 · ${description}`, '→'));
}
