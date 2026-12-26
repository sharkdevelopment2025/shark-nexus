// Real screenshots of the Shark Nexus app. To refresh one, replace its file in public/img/app and update the size here.
import { html, raw } from '../lib/html.js';

const SHOTS = {
  chat: [1700, 1062, 'The Shark Nexus Windows app: a community chat with reactions, a poll, the member list and a live stage'],
  plaza: [1375, 1077, 'Nexus Plaza, a 3D place where players’ characters meet, dance and chat in speech bubbles'],
  land: [1375, 1077, 'A house with a garden, pond and shark statue that a player built on their SharkLand plot'],
  creator: [1375, 1077, 'A player at the start of an obstacle course made in SharkCreator, with lava, a spinning bar and platforms'],
  'creator-edit': [1375, 1077, 'The SharkCreator editor, with a course and the parts to build it from'],
  bingo: [1375, 1077, 'The Bingo Hall: the caller’s ball reads 71, Bang on the drum, beside four tickets with numbers marked'],
  chess: [790, 954, 'A chess game in SharkGames, with the allowed moves highlighted'],
  feed: [1105, 1012, 'The Shark Nexus feed, with a picture post, likes and comments'],
  voice: [1375, 822, 'Four people talking in a voice room'],
  roles: [1375, 1077, 'Setting what each role in a community can do'],
  theme: [1375, 1077, 'Choosing a theme and accent colour'],
  'phone-chat': [620, 1262, 'Community chat on a phone'],
  'phone-plaza': [620, 1262, 'Nexus Plaza on a phone, with touch controls'],
  'phone-bingo': [620, 1262, 'The Bingo Hall on a phone'],
};

export const shot = (name, { eager, phone } = {}) => {
  const [w, h, alt] = SHOTS[name];
  return html`<figure class="shot ${phone ? 'phone' : ''}"><img src="/img/app/${name}.webp" alt="${alt}" width="${w}" height="${h}" ${eager ? raw('fetchpriority="high"') : raw('loading="lazy"')} decoding="async"></figure>`;
};
export const phones = () => html`<div class="phones">${['phone-chat', 'phone-plaza', 'phone-bingo'].map((n) => shot(n, { phone: true }))}</div>`;
