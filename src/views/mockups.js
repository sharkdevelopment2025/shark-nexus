// Original, illustrative Shark Nexus desktop interface drawn in HTML and CSS.
import { html, icon, raw } from '../lib/html.js';

const av = (letter, hue, live) => html`<span class="av ${live ? 'live' : ''}" style="--h:${hue}">${letter}</span>`;

const frame = (label, active, inner) => html`<figure class="mock" role="img" aria-label="${label}">
  <div aria-hidden="true">
    <div class="mk-top">
      <img src="/img/shark.webp" alt="" width="34" height="21">
      <div class="mk-pills">${['Apex Reef', 'Night Raiders', 'Pixel Forge'].map((n, i) => html`<span class="${i === active ? 'on' : ''}">${n}</span>`)}</div>
      <span class="mk-search">${icon('search')} Jump to…</span>
      <span class="mk-win">${icon('minus')}${icon('square')}${icon('x')}</span>
    </div>
    <div class="mk-body">${inner}</div>
  </div></figure>`;

const streams = (on) => html`<div class="mk-streams">
  <h4>Text</h4>
  ${['lobby', 'strategy', 'clips'].map((n) => html`<p class="${n === on ? 'on' : ''}">${icon('hash')} ${n}</p>`)}
  <h4>Voice</h4>
  ${['War room', 'Chill deck'].map((n) => html`<p class="${n === on ? 'on' : ''}">${icon('audio-lines')} ${n}</p>`)}
  <h4>Events</h4>
  <p>${icon('calendar-days')} Fri scrims</p>
</div>`;

const msg = (who, hue, time, text, extra) => html`<div class="mk-msg">${av(who[0], hue)}<div><b>${who}</b> <small>${time}</small><p>${text}</p>${extra || ''}</div></div>`;

const dock = () => html`<div class="mk-dock"><span class="wave">${raw('<i></i>'.repeat(12))}</span><span class="mk-room">War room</span>
  <span class="mk-ctl">${icon('mic')}</span><span class="mk-ctl">${icon('headphones')}</span><span class="mk-ctl">${icon('screen-share')}</span><span class="mk-ctl end">${icon('phone-off')}</span></div>`;

export const chatMock = () => frame('Shark Nexus desktop preview: a community chat with an event card and a voice bar', 0, html`
  ${streams('strategy')}
  <div class="mk-main">
    ${msg('Nova', 265, '20:14', 'New map is live. Who is up for scrims tonight?')}
    ${msg('Rook', 190, '20:15', 'In. Uploading last week’s route so we can fix the rotation.', html`<span class="mk-file">${icon('film')} rotation-review.mp4</span>`)}
    ${msg('Kestrel', 310, '20:17', 'Added it to the calendar.', html`<span class="mk-event">${icon('swords')}<span><b>Friday scrims</b><small>21:00 · War room</small></span><em>Join</em></span>`)}
    ${dock()}
  </div>
  <div class="mk-side"><h4>In voice</h4>
    ${[['Nova', 265, true], ['Rook', 190, false], ['Kestrel', 310, false]].map(([n, h, l]) => html`<p>${av(n[0], h, l)} ${n}</p>`)}
    <h4>Online</h4>
    ${[['Vex', 225], ['Juno', 280]].map(([n, h]) => html`<p>${av(n[0], h)} ${n}</p>`)}
  </div>`);

export const voiceMock = () => frame('Shark Nexus voice room preview', 1, html`
  ${streams('War room')}
  <div class="mk-main mk-voice">
    <div class="orbit">${[['Nova', 265, true], ['Rook', 190], ['Vex', 225], ['Juno', 300]].map(([n, h, l]) => html`<div>${av(n[0], h, l)}<span>${n}</span></div>`)}</div>
    ${dock()}
  </div>`);

export const videoMock = () => frame('Shark Nexus video call preview with screen sharing', 2, html`
  <div class="mk-main mk-video">
    <div class="screen"><span>${icon('screen-share')} Rook is sharing a screen</span><svg viewBox="0 0 320 150" preserveAspectRatio="none"><path d="M0 120 L50 90 L90 105 L140 50 L190 75 L240 30 L320 60 V150 H0Z"/><circle cx="140" cy="50" r="6"/><circle cx="240" cy="30" r="6"/></svg></div>
    <div class="tiles">${[['Nova', 265], ['Rook', 190], ['Kestrel', 310]].map(([n, h]) => html`<div style="--h:${h}">${icon('user-round')}<span>${n}</span></div>`)}</div>
    ${dock()}
  </div>`);

export const modMock = () => frame('Shark Nexus moderation and roles preview', 0, html`
  <div class="mk-main mk-mod">
    <h3>Roles &amp; permissions</h3>
    ${[['Captain', 265, [1, 1, 1]], ['Moderator', 190, [1, 1, 0]], ['Member', 310, [1, 0, 0]]].map(([r, h, p]) => html`<div class="role"><b style="--h:${h}">${r}</b>${['Speak', 'Moderate', 'Manage'].map((l, i) => html`<span class="${p[i] ? 'yes' : ''}">${icon(p[i] ? 'check' : 'minus')} ${l}</span>`)}</div>`)}
    <div class="role log">${icon('shield-check')} Filter held a suspicious link in #lobby for review</div>
  </div>`);

export const themeMock = () => frame('Shark Nexus theme customisation preview', 1, html`
  <div class="mk-main mk-theme">
    <h3>Make it yours</h3>
    <div class="swatches">${[265, 190, 215, 310, 160].map((h, i) => html`<span class="${i === 0 ? 'on' : ''}" style="--h:${h}"></span>`)}</div>
    <div class="profile">${av('N', 265)}<div><b>Nova</b><small>Support main · Building a clan</small></div></div>
    <div class="bars"><i></i><i></i><i></i></div>
  </div>`);
