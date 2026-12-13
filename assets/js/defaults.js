// Default welcome page. The admin panel saves overrides to site_settings.welcome.
export const WELCOME_DEFAULTS = {
  layout: 'split', // split | center | panel
  announcement: '',
  tagline: 'your unreleased music, organised',
  title: 'TRACKLIST',
  subtitle: 'Upload beats, stems and ideas. Sort them into projects and folders, then share private, password-locked or public links in one click.',
  ctaPrimary: 'Start free',
  ctaSecondary: 'See how it works',
  colorA: '#FF9A62',
  colorB: '#FF2E7E',
  colorInk: '#18131C',
  labelText: '',
  show3d: true,
  blobCount: 7,
  rings: true,
  showcaseTitle: 'Your library, in three dimensions',
  showcaseText: 'Every project is a record, every folder is a real folder. Hover to pull them off the shelf, and put your own art on anything.',
  featuresTitle: 'Built for how producers actually work',
  features: [
    { icon: 'folder', title: 'Projects and folders', text: 'Hit + to make a project or a folder, then drag things wherever they belong. Pin the ones you open every day.' },
    { icon: 'key', title: 'Private, public or password', text: 'Every project and folder has its own settings and its own unguessable link. Lock it with a password in a second.' },
    { icon: 'play', title: 'Play before you download', text: 'A waveform player for .mp3 and .wav, and a piano roll that actually plays your .mid files.' },
    { icon: 'download', title: 'You decide on downloads', text: 'Let people grab the files, or keep it listen-only. Switch it per project or per folder.' },
    { icon: 'chat', title: 'Comments on the waveform', text: 'Listeners drop notes at the exact second. "The 808 is too loud at 0:42" lands right on 0:42.' },
    { icon: 'history', title: 'Versions, plays and saves', text: 'Replace a bounce and keep v1, v2, v3. See plays and get notified when someone saves your work.' },
  ],
  stepsTitle: 'From bounce to link in three moves',
  steps: [
    { title: 'Drop your files', text: 'Drag in .mp3, .wav or .midi. Name the project, add a cover, done.' },
    { title: 'Pick who can listen', text: 'Keep it private, share it openly, or set a password. Add an expiry if the link should die.' },
    { title: 'Send the link', text: 'Anyone with it can play, comment and save it to their own Tracklist library.' },
  ],
  freeTitle: 'Free',
  freeText: 'Up to {limit} tracks, every feature included.',
  premiumTitle: 'Premium',
  premiumText: 'Unlimited tracks, projects and folders.',
  premiumNote: 'Premium is switched on by the Tracklist team for now. Message us to get it.',
  footerText: 'Tracklist. Made for producers.',
};

export function mergeWelcome(v) {
  const out = { ...WELCOME_DEFAULTS, ...(v || {}) };
  if (!Array.isArray(out.features) || !out.features.length) out.features = WELCOME_DEFAULTS.features;
  if (!Array.isArray(out.steps) || !out.steps.length) out.steps = WELCOME_DEFAULTS.steps;
  return out;
}
