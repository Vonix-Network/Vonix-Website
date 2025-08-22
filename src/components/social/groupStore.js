// Simple in-memory store for social groups
// Not persisted; suitable for demo/testing.

let nextId = 4
const groups = new Map()

function persist() {
  try {
    const arr = Array.from(groups.values())
    localStorage.setItem('vnx_social_groups', JSON.stringify({ nextId, items: arr }))
  } catch {
    // ignore persistence errors (e.g., privacy mode)
  }
}

function seed() {
  const seedItems = [
    {
      id: 1,
      slug: 'vanilla-builders',
      name: 'Vanilla Builders',
      members: 84,
      blurb: 'Showcase builds and share tips for survival mode.',
      tag: 'Builds',
      emoji: '🧱',
      about:
        'A place for survival-focused builders to share screenshots, timelapses, and techniques. Weekly prompts and friendly feedback encouraged.',
      rules: [
        'Be respectful and keep feedback constructive.',
        'Tag spoilers for large base reveals.',
        'No schematics from paid packs without credit/permission.',
      ],
      posts: [
        { id: 1, author: 'Nova', ts: 'Today 11:10', content: 'New bridge design over the river—using spruce + stone mix.' },
        { id: 2, author: 'Arc', ts: 'Yesterday 19:32', content: 'Terraforming guide: softening cliff edges without losing character.' },
      ],
      privacy: 'public',
      joinPolicy: 'open',
    },
    {
      id: 2,
      slug: 'bmc5-adventurers',
      name: 'BMC5 Adventurers',
      members: 61,
      blurb: 'Party up for quests, dungeons, and exploration.',
      tag: 'Adventure',
      emoji: '🗺️',
      about:
        'Coordinate Better MC • BMC5 adventures: quest lines, boss runs, and shared waypoints. Post gear loadouts and mod tips.',
      rules: [
        'Use the LFG tag when forming groups.',
        'Keep spoilers in threads; title with [SPOILER].',
        'No location griefing—respect bases and landmarks.',
      ],
      posts: [
        { id: 1, author: 'Skye', ts: 'Today 08:48', content: 'Dungeon route map v2 posted—safer nether entry.' },
        { id: 2, author: 'Jett', ts: 'Mon 21:05', content: 'Recommended charms for the end boss fight?' },
      ],
      privacy: 'public',
      joinPolicy: 'open',
    },
    {
      id: 3,
      slug: 'economy-trading',
      name: 'Economy & Trading',
      members: 32,
      blurb: 'Auctions, shops, trading routes, and prices.',
      tag: 'Economy',
      emoji: '💰',
      about:
        'Buy/sell, post price checks, and share shop coordinates. Weekly market summaries and rare item spotlights.',
      rules: [
        'No scams; keep trades clear and documented.',
        'Use coord tags for shop locations.',
        'Follow server economy guidelines.',
      ],
      posts: [
        { id: 1, author: 'Mint', ts: 'Today 13:02', content: 'Buying shulkers of deepslate tiles—DM offers.' },
        { id: 2, author: 'Koda', ts: 'Sun 15:44', content: 'Shop restock: rockets, quartz, and prismarine.' },
      ],
      privacy: 'public',
      joinPolicy: 'open',
    },
  ]
  for (const g of seedItems) groups.set(g.slug, g)
}
try {
  const raw = localStorage.getItem('vnx_social_groups')
  if (raw) {
    const data = JSON.parse(raw)
    if (data && Array.isArray(data.items)) {
      for (const g of data.items) groups.set(g.slug, g)
      if (typeof data.nextId === 'number') nextId = Math.max(nextId, data.nextId)
    }
  } else {
    seed()
    persist()
  }
} catch {
  // Fallback to seed if localStorage is unavailable
  if (groups.size === 0) seed()
}

export function listGroups() {
  return Array.from(groups.values()).map(g => ({
    id: g.id,
    slug: g.slug,
    name: g.name,
    members: g.members ?? 0,
    blurb: g.blurb ?? '',
    tag: g.tag ?? 'General',
    emoji: g.emoji ?? '👥',
  }))
}

export function getGroup(slug) {
  const g = groups.get(slug)
  if (!g) return null
  return {
    ...g,
    about: g.about ?? 'This group was just created. Add an about section soon!',
    rules: g.rules ?? [
      'Be kind and keep discussions on-topic.',
      'Follow server and community guidelines.',
    ],
    posts: g.posts ?? [],
  }
}

export function createGroup({ name, slug, blurb, privacy = 'public', joinPolicy = 'open' }) {
  const cleanSlug = slug.toLowerCase()
  if (!cleanSlug || groups.has(cleanSlug)) return { ok: false, error: 'Slug already exists.' }
  const g = {
    id: nextId++,
    slug: cleanSlug,
    name: name,
    blurb: blurb || '',
    members: 1,
    tag: 'General',
    emoji: '👥',
    privacy,
    joinPolicy,
    about: 'A new community space. Fill in details and start posting!',
    rules: [
      'Be kind and keep discussions on-topic.',
      'Follow server and community guidelines.',
    ],
    posts: [],
  }
  groups.set(cleanSlug, g)
  persist()
  return { ok: true, group: g }
}
