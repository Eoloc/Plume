// Tests de la liste des fils et des en-têtes de Plume Mail (src/shared/mail-list.ts),
// lancés par npm test (lanceur de tests intégré à Node, sans Electron).

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import type { MailThread } from '../../shared/mail.ts'
import {
  applyFiling,
  categoryConversations,
  matchesQuery,
  applyThreadAction,
  avatarColor,
  CONVERSATION_GAP_MS,
  decodeEntities,
  displayName,
  emailAddress,
  firstName,
  groupByPeople,
  groupThreads,
  isForwardSubject,
  isReplySubject,
  MAIL_AVATAR_COLORS,
  MAX_CONVERSATION_THREADS,
  matchesFolder,
  mergeMessages,
  mergeThreads,
  messageIdsOf,
  normalizeSubject,
  peopleKey,
  peopleLabel,
  peopleSearch,
  splitAddresses,
  subjectHistory,
  threadPeople
} from '../../shared/mail-list.ts'

function thread(
  accountId: string,
  id: string,
  date: number,
  more: Partial<MailThread> = {}
): MailThread {
  return {
    accountId,
    id,
    threadIds: [id],
    subject: id,
    snippet: '',
    senders: [],
    recipients: [],
    date,
    firstDate: date,
    messageCount: 1,
    lastIsOwn: false,
    unread: false,
    starred: false,
    inInbox: true,
    inTrash: false,
    addresses: [],
    correspondents: [],
    isNewsletter: false,
    messageIds: [],
    citedIds: [],
    firstSender: '',
    isForward: false,
    forwardTo: [],
    folders: [],
    category: 'primary',
    categorySender: '',
    categoryDate: date,
    ...more
  }
}

const DAY = 24 * 60 * 60 * 1000

const ids = (threads: readonly MailThread[]): string[] => threads.map(({ id }) => id)

describe('mergeThreads', () => {
  test('réunit les comptes, du plus récent au plus ancien', () => {
    const perso = [thread('perso', 'p1', 50), thread('perso', 'p2', 10)]
    const pro = [thread('pro', 'b1', 40), thread('pro', 'b2', 20)]
    const merged = mergeThreads([
      { threads: perso, hasMore: false },
      { threads: pro, hasMore: false }
    ])
    assert.deepEqual(ids(merged), ['p1', 'b1', 'b2', 'p2'])
  })

  test("s'arrête au plus ancien fil chargé d'un compte qui en a encore", () => {
    // Le compte pro a d'autres fils, plus anciens que 30 mais peut-être plus
    // récents que 10 : le fil p2 (10) attend le chargement suivant.
    const merged = mergeThreads([
      { threads: [thread('perso', 'p1', 50), thread('perso', 'p2', 10)], hasMore: false },
      { threads: [thread('pro', 'b1', 40), thread('pro', 'b2', 30)], hasMore: true }
    ])
    assert.deepEqual(ids(merged), ['p1', 'b1', 'b2'])
  })

  test('prend la limite la plus récente quand plusieurs comptes en ont encore', () => {
    const merged = mergeThreads([
      { threads: [thread('perso', 'p1', 50), thread('perso', 'p2', 35)], hasMore: true },
      { threads: [thread('pro', 'b1', 40), thread('pro', 'b2', 20)], hasMore: true }
    ])
    assert.deepEqual(ids(merged), ['p1', 'b1', 'p2'])
  })

  test('ignore un compte sans fil', () => {
    const merged = mergeThreads([
      { threads: [], hasMore: true },
      { threads: [thread('pro', 'b1', 40)], hasMore: false }
    ])
    assert.deepEqual(ids(merged), ['b1'])
  })
})

describe('en-têtes', () => {
  test('nom affiché', () => {
    assert.equal(displayName('Jean Dupont <jean@exemple.fr>'), 'Jean Dupont')
    assert.equal(displayName('"Dupont, Jean" <jean@exemple.fr>'), 'Dupont, Jean')
    assert.equal(displayName('<jean@exemple.fr>'), 'jean@exemple.fr')
    assert.equal(displayName('jean@exemple.fr'), 'jean@exemple.fr')
  })

  test('adresse e-mail', () => {
    assert.equal(emailAddress('Jean <Jean@Exemple.fr>'), 'jean@exemple.fr')
    assert.equal(emailAddress('jean@exemple.fr'), 'jean@exemple.fr')
  })

  test('liste d’adresses, virgules entre guillemets comprises', () => {
    assert.deepEqual(splitAddresses('"Dupont, Jean" <j@x.fr>, Marie <m@x.fr>'), [
      '"Dupont, Jean" <j@x.fr>',
      'Marie <m@x.fr>'
    ])
    assert.deepEqual(splitAddresses(''), [])
  })

  test('entités HTML des extraits', () => {
    assert.equal(decodeEntities('L&#39;été &amp; l&apos;hiver'), "L'été & l'hiver")
    assert.equal(decodeEntities('&lt;b&gt; &#x41; &inconnue;'), '<b> A &inconnue;')
  })
})

describe('matchesFolder et applyThreadAction', () => {
  test('un fil archivé quitte la boîte de réception, pas « Tous les messages »', () => {
    const archived = applyThreadAction(thread('perso', 'a', 1), 'archive')
    assert.equal(matchesFolder(archived, 'primary'), false)
    assert.equal(matchesFolder(archived, 'all'), true)
    assert.equal(matchesFolder(applyThreadAction(archived, 'unarchive'), 'primary'), true)
  })

  test('un fil à la corbeille n’apparaît que dans la corbeille', () => {
    const trashed = applyThreadAction(thread('perso', 't', 1), 'trash')
    for (const folder of ['primary', 'promotions', 'social', 'updates', 'sent', 'all'] as const) {
      assert.equal(matchesFolder(trashed, folder), false, folder)
    }
    assert.equal(matchesFolder(trashed, 'trash'), true)
  })

  test('restaurer un fil le remet dans la boîte de réception', () => {
    const archived = { ...thread('perso', 'r', 1), inInbox: false, inTrash: true }
    const restored = applyThreadAction(archived, 'untrash')
    assert.equal(matchesFolder(restored, 'primary'), true)
    assert.equal(matchesFolder(restored, 'trash'), false)
  })

  test('lu, non lu, suivi : le fil reste où il est', () => {
    const base = thread('perso', 'l', 1)
    assert.equal(applyThreadAction(base, 'unread').unread, true)
    assert.equal(applyThreadAction({ ...base, unread: true }, 'read').unread, false)
    assert.equal(applyThreadAction(base, 'star').starred, true)
    assert.equal(applyThreadAction({ ...base, starred: true }, 'unstar').starred, false)
    assert.equal(matchesFolder(applyThreadAction(base, 'star'), 'primary'), true)
  })
})

describe('les quatre boîtes (PLU-136)', () => {
  const promo = thread('perso', 'promo', 2, { category: 'promotions' })
  const mail = thread('perso', 'mail', 1)

  test('chaque fil de la boîte de réception est dans une seule boîte', () => {
    const boxes = ['primary', 'promotions', 'social', 'updates'] as const
    for (const item of [promo, mail]) {
      assert.deepEqual(
        boxes.filter((box) => matchesFolder(item, box)),
        [item.category]
      )
    }
    const archived = applyThreadAction(promo, 'archive')
    assert.equal(matchesFolder(archived, 'promotions'), false)
  })

  test('une recherche depuis une boîte porte sur toute la boîte de réception', () => {
    assert.equal(matchesQuery(promo, { folder: 'primary', search: '' }), false)
    assert.equal(matchesQuery(promo, { folder: 'primary', search: 'soldes' }), true)
    const archived = applyThreadAction(promo, 'archive')
    assert.equal(matchesQuery(archived, { folder: 'primary', search: 'soldes' }), false)
    assert.equal(matchesQuery(promo, { folder: 'trash', search: 'soldes' }), false)
  })

  test('classer change la boîte, rien d’autre', () => {
    assert.deepEqual(applyFiling(promo, { category: 'primary' }), { ...promo, category: 'primary' })
  })

  test('une conversation de deux boîtes : celle de son dernier message reçu', () => {
    const first = thread('perso', 'a', 1, { correspondents: ['marie@x.fr'], subject: 'Commande' })
    const last = thread('perso', 'b', 2, {
      correspondents: ['marie@x.fr'],
      subject: 'Re: Commande',
      category: 'updates'
    })
    assert.deepEqual(ids(categoryConversations([first], [last], 'primary')), [])
    const [row] = categoryConversations([last], [first], 'updates')
    assert.deepEqual(row?.threadIds.toSorted(), ['a', 'b'])
  })

  test('une réponse envoyée à part ne change pas la boîte', () => {
    const received = thread('perso', 'a', 1, {
      correspondents: ['marie@x.fr'],
      subject: 'Commande',
      category: 'updates'
    })
    const sent = thread('perso', 'b', 2, {
      correspondents: ['marie@x.fr'],
      subject: 'Re: Commande',
      categoryDate: 0
    })
    assert.equal(groupThreads([received, sent])[0]?.category, 'updates')
  })

  test('mergeThreads : un compte qui a chargé plus loin que ses fils montrés', () => {
    const pro = [thread('pro', 'p', 5)]
    const merged = mergeThreads([
      { threads: [thread('perso', 'a', 10)], hasMore: true, oldest: 3 },
      { threads: pro, hasMore: false }
    ])
    assert.deepEqual(ids(merged), ['a', 'p'])
  })
})

describe('normalizeSubject', () => {
  test('retire les préfixes de réponse et de transfert, même répétés', () => {
    const expected = '[test plume] point projet'
    for (const subject of [
      '[Test Plume] Point projet',
      'Re: [Test Plume] Point projet',
      'RE: RE: [Test Plume] Point projet',
      'Fwd: Re: [Test Plume] Point projet',
      'TR : [Test Plume] Point projet',
      'Réf: [Test Plume] Point projet',
      'AW: WG: RV: R: [Test Plume] Point projet',
      'Re[2]: [Test Plume] Point projet',
      'Re(3) : fw: [Test Plume]   Point   projet '
    ]) {
      assert.equal(normalizeSubject(subject), expected, subject)
    }
  })

  test('ne retire que des préfixes en tête', () => {
    assert.equal(normalizeSubject('Retour : le colis'), 'retour : le colis')
    assert.equal(normalizeSubject('Point : Re: suite'), 'point : re: suite')
    assert.equal(normalizeSubject('Re:'), '')
    assert.equal(normalizeSubject(''), '')
  })

  test('reconnaît une réponse', () => {
    assert.equal(isReplySubject('Re: Bonjour'), true)
    assert.equal(isReplySubject('TR : Bonjour'), true)
    assert.equal(isReplySubject('Bonjour'), false)
    assert.equal(isReplySubject('Rendez-vous: lundi'), false)
  })

  test('reconnaît un transfert', () => {
    assert.equal(isForwardSubject('Fwd: Bonjour'), true)
    assert.equal(isForwardSubject('TR : Bonjour'), true)
    assert.equal(isForwardSubject('Re: Fwd: Bonjour'), false)
    assert.equal(isForwardSubject('Bonjour'), false)
  })
})

describe('messageIdsOf', () => {
  test('identifiants entre « < > », en minuscules, sans doublon', () => {
    assert.deepEqual(messageIdsOf('<A1@Mail.Gmail.com>'), ['a1@mail.gmail.com'])
    assert.deepEqual(messageIdsOf('<a@x.fr>\r\n <b@y.fr> <a@x.fr>'), ['a@x.fr', 'b@y.fr'])
    assert.deepEqual(messageIdsOf('a@x.fr'), ['a@x.fr'])
    assert.deepEqual(messageIdsOf(''), [])
  })
})

describe('groupThreads', () => {
  const marie = ['marie@exemple.fr']
  const base = (id: string, subject: string, day: number, more: Partial<MailThread> = {}) =>
    thread('perso', id, day * DAY, { subject, correspondents: marie, ...more })

  test('réunit les réponses écrites comme de nouveaux mails, à l’heure de la dernière', () => {
    const grouped = groupThreads([
      base('t3', 'Re: Re: [Test Plume] Point projet', 3, { unread: true, snippet: 'Parfait' }),
      base('autre', 'Recette de la tarte', 2),
      base('t1', '[Test Plume] Point projet', 1, { messageCount: 1, senders: ['Marie'] }),
      base('t2', 'Re: [Test Plume] Point projet', 2, { messageCount: 2, senders: ['moi'] })
    ])
    assert.deepEqual(ids(grouped), ['t1', 'autre'])
    const [conversation] = grouped
    assert.ok(conversation)
    assert.deepEqual(conversation.threadIds, ['t3', 't2', 't1'])
    assert.equal(conversation.subject, '[Test Plume] Point projet')
    assert.equal(conversation.date, 3 * DAY)
    assert.equal(conversation.firstDate, 1 * DAY)
    assert.equal(conversation.messageCount, 4)
    assert.equal(conversation.unread, true)
    assert.equal(conversation.snippet, 'Parfait')
    assert.deepEqual(conversation.senders, ['Marie', 'moi'])
  })

  test('« Toi : » vient du dernier message de la conversation', () => {
    const [mine] = groupThreads([
      base('a', 'Projet', 1),
      base('b', 'Re: Projet', 2, { lastIsOwn: true })
    ])
    assert.equal(mine?.lastIsOwn, true)
    const [theirs] = groupThreads([
      base('a', 'Projet', 1, { lastIsOwn: true }),
      base('b', 'Re: Projet', 2)
    ])
    assert.equal(theirs?.lastIsOwn, false)
  })

  test('ne réunit pas deux personnes différentes au même objet générique', () => {
    const grouped = groupThreads([
      base('a', 'Bonjour', 1, { correspondents: ['paul@exemple.fr'] }),
      base('b', 'Re: Bonjour', 2, { correspondents: ['lea@exemple.fr'] })
    ])
    assert.equal(grouped.length, 2)
  })

  test('ne réunit pas deux mails sans « Re: » (factures mensuelles)', () => {
    const grouped = groupThreads([base('janvier', 'Facture', 1), base('fevrier', 'Facture', 31)])
    assert.equal(grouped.length, 2)
  })

  test('ne réunit pas des fils trop éloignés dans le temps', () => {
    const far = 1 + CONVERSATION_GAP_MS / DAY + 1
    const grouped = groupThreads([base('a', 'Projet', 1), base('b', 'Re: Projet', far)])
    assert.equal(grouped.length, 2)
    const near = groupThreads([base('a', 'Projet', 1), base('b', 'Re: Projet', far - 2)])
    assert.equal(near.length, 1)
  })

  test('laisse seuls les lettres d’information, les objets vides et les autres comptes', () => {
    assert.equal(
      groupThreads([
        base('a', 'La Gazette', 1, { isNewsletter: true }),
        base('b', 'Re: La Gazette', 2)
      ]).length,
      2
    )
    assert.equal(groupThreads([base('a', '', 1), base('b', 'Re:', 2)]).length, 2)
    assert.equal(
      groupThreads([base('a', 'Projet', 1), { ...base('b', 'Re: Projet', 2), accountId: 'pro' }])
        .length,
      2
    )
  })

  test('une conversation est dans la boîte si l’un de ses fils y est', () => {
    const [conversation] = groupThreads([
      base('a', 'Projet', 1, { inInbox: false }),
      base('b', 'Re: Projet', 2)
    ])
    assert.ok(conversation)
    assert.equal(matchesFolder(conversation, 'primary'), true)
    assert.equal(matchesFolder(applyThreadAction(conversation, 'archive'), 'primary'), false)
  })

  test('mergeThreads trie les conversations par leur dernier message', () => {
    const perso = groupThreads([base('a', 'Projet', 1), base('b', 'Re: Projet', 5)])
    const pro = [thread('pro', 'p', 3 * DAY)]
    const merged = mergeThreads([
      { threads: perso, hasMore: false },
      { threads: pro, hasMore: false }
    ])
    assert.deepEqual(ids(merged), ['a', 'p'])
  })
})

describe('groupThreads : changement d’objet (en-têtes de réponse)', () => {
  const jean = ['jean@exemple.fr']
  // Fil dont le premier message a pour Message-ID <id>@x et cite les
  // messages donnés (In-Reply-To, References).
  const mail = (
    id: string,
    subject: string,
    day: number,
    cites: readonly string[] = [],
    more: Partial<MailThread> = {}
  ): MailThread =>
    thread('perso', id, day * DAY, {
      subject,
      correspondents: jean,
      messageIds: [`${id}@x`],
      citedIds: cites.map((cited) => `${cited}@x`),
      firstSender: 'jean@exemple.fr',
      ...more
    })

  test('une réponse qui change l’objet reste dans la conversation, au nouvel objet', () => {
    const grouped = groupThreads([
      mail('a', 'Ancien', 1),
      mail('b', 'Nouveau', 200, ['a'], { unread: true })
    ])
    assert.equal(grouped.length, 1)
    const [conversation] = grouped
    assert.ok(conversation)
    assert.equal(conversation.id, 'a')
    assert.deepEqual(conversation.threadIds, ['b', 'a'])
    assert.equal(conversation.subject, 'Nouveau')
    assert.equal(conversation.unread, true)
  })

  test('l’objet de la ligne reste celui écrit la première fois', () => {
    const [conversation] = groupThreads([
      mail('a', 'Ancien', 1),
      mail('b', 'Nouveau', 2, ['a']),
      mail('c', 'Re: Nouveau', 3)
    ])
    assert.ok(conversation)
    assert.equal(conversation.subject, 'Nouveau')
    assert.deepEqual(conversation.threadIds, ['c', 'b', 'a'])
  })

  test('une chaîne A, B, C forme une seule conversation', () => {
    const grouped = groupThreads([
      mail('c', 'Troisième', 3, ['b', 'a']),
      mail('a', 'Premier', 1),
      mail('b', 'Deuxième', 2, ['a'])
    ])
    assert.deepEqual(ids(grouped), ['a'])
    assert.equal(grouped[0]?.subject, 'Troisième')
  })

  test('un nouveau mail aux mêmes personnes, sans en-têtes de réponse, reste à part', () => {
    const grouped = groupThreads([mail('a', 'Ancien', 1), mail('b', 'Re: Autre chose', 2)])
    assert.equal(grouped.length, 2)
  })

  test('un transfert à d’autres personnes reste à part', () => {
    // Jean transfère à Paul (le compte en copie) : seul Jean est commun.
    const toOthers = groupThreads([
      mail('a', 'Ancien', 1),
      mail('b', 'TR: Ancien', 2, ['a'], { correspondents: ['jean@exemple.fr', 'paul@y.fr'] })
    ])
    assert.equal(toOthers.length, 2)
    // Le compte transfère à Paul.
    const mine = groupThreads([
      mail('a', 'Ancien', 1),
      mail('b', 'Fwd: Ancien', 2, ['a'], { correspondents: ['paul@y.fr'], firstSender: 'moi@x' })
    ])
    assert.equal(mine.length, 2)
    // Transfert aux mêmes personnes : la conversation continue.
    const same = groupThreads([
      mail('a', 'Ancien', 1),
      mail('b', 'Fwd: Ancien', 2, ['a'], { firstSender: 'moi@x' })
    ])
    assert.equal(same.length, 1)
  })

  test('une réponse sans correspondant commun reste à part', () => {
    const grouped = groupThreads([
      mail('a', 'Ancien', 1),
      mail('b', 'Nouveau', 2, ['a'], { correspondents: ['lea@exemple.fr'] })
    ])
    assert.equal(grouped.length, 2)
  })

  test('jamais deux comptes ensemble', () => {
    const grouped = groupThreads([
      mail('a', 'Ancien', 1),
      { ...mail('b', 'Nouveau', 2, ['a']), accountId: 'pro' }
    ])
    assert.equal(grouped.length, 2)
  })

  test('jamais une lettre d’information', () => {
    assert.equal(
      groupThreads([
        mail('a', 'La Gazette', 1, [], { isNewsletter: true }),
        mail('b', 'Avis', 2, ['a'])
      ]).length,
      2
    )
    assert.equal(
      groupThreads([mail('a', 'Ancien', 1), mail('b', 'Promo', 2, ['a'], { isNewsletter: true })])
        .length,
      2
    )
  })

  test('un objet vide se réunit par les en-têtes', () => {
    assert.equal(groupThreads([mail('a', 'Ancien', 1), mail('b', '', 2, ['a'])]).length, 1)
  })

  test('au plus MAX_CONVERSATION_THREADS fils', () => {
    const threads = Array.from({ length: MAX_CONVERSATION_THREADS + 5 }, (_item, index) =>
      mail(`t${String(index)}`, `Objet ${String(index)}`, index + 1, index === 0 ? [] : ['t0'])
    )
    const sizes = groupThreads(threads).map(({ threadIds }) => threadIds.length)
    assert.equal(Math.max(...sizes), MAX_CONVERSATION_THREADS)
    assert.equal(
      sizes.reduce((sum, size) => sum + size, 0),
      MAX_CONVERSATION_THREADS + 5
    )
  })
})

describe('subjectHistory', () => {
  test('objet actuel et objets précédents, tels qu’écrits la première fois', () => {
    assert.deepEqual(subjectHistory(['Ancien', 'Re: Ancien', 'Nouveau', 'RE: nouveau']), {
      current: 'Nouveau',
      previous: ['Ancien']
    })
    assert.deepEqual(subjectHistory(['A', 'B', 'C']), { current: 'C', previous: ['A', 'B'] })
    assert.deepEqual(subjectHistory(['Projet', 'Re: Projet']), { current: 'Projet', previous: [] })
    assert.deepEqual(subjectHistory([]), { current: '', previous: [] })
  })
})

describe('groupByPeople', () => {
  const jean = 'Jean Dupont <jean@x.fr>'
  const paul = 'Paul <paul@y.fr>'
  const withPeople = (
    accountId: string,
    id: string,
    date: number,
    people: readonly string[],
    more: Partial<MailThread> = {}
  ): MailThread =>
    thread(accountId, id, date, {
      addresses: [...people],
      correspondents: people.map(emailAddress),
      ...more
    })

  test('une ligne par ensemble de correspondants, quels que soient les objets', () => {
    const rows = groupByPeople([
      withPeople('perso', 'facture', 3 * DAY, [jean], { subject: 'Facture', unread: true }),
      withPeople('perso', 'vacances', 2 * DAY, [jean], { subject: 'Vacances' }),
      withPeople('perso', 'ancien', DAY - 365 * DAY, [jean], { subject: 'Il y a un an' })
    ])
    assert.equal(rows.length, 1)
    const [row] = rows
    assert.ok(row)
    assert.deepEqual(row.threadIds, ['facture', 'vacances', 'ancien'])
    // Le fil le plus récent donne l'objet, la date et l'extrait ; le plus ancien l'identifiant.
    assert.equal(row.subject, 'Facture')
    assert.equal(row.date, 3 * DAY)
    assert.equal(row.id, 'ancien')
    assert.equal(row.messageCount, 3)
    assert.equal(row.unread, true)
  })

  test('Jean seul et le groupe Jean, Paul font deux lignes', () => {
    const rows = groupByPeople([
      withPeople('perso', 'seul', 2, [jean]),
      withPeople('perso', 'groupe', 1, [jean, paul]),
      // L'ordre et la casse des adresses ne comptent pas.
      withPeople('perso', 'groupe2', 0, ['PAUL <Paul@Y.fr>', jean])
    ])
    assert.deepEqual(
      rows.map(({ threadIds }) => threadIds),
      [['seul'], ['groupe', 'groupe2']]
    )
  })

  test('les lettres d’information se regroupent par expéditeur', () => {
    const monde = 'Le Monde <lettre@monde.fr>'
    const rows = groupByPeople([
      withPeople('perso', 'm1', 3, [monde, 'liste@monde.fr'], { isNewsletter: true }),
      withPeople('perso', 'm2', 2, [monde], { isNewsletter: true }),
      withPeople('perso', 'autre', 1, ['Autre <info@autre.fr>'], { isNewsletter: true })
    ])
    assert.deepEqual(
      rows.map(({ threadIds }) => threadIds),
      [['m1', 'm2'], ['autre']]
    )
    assert.equal(rows[0]?.isNewsletter, true)
  })

  test('les mails envoyés à soi-même forment la ligne « Toi »', () => {
    const rows = groupByPeople([
      withPeople('perso', 'note1', 2, []),
      withPeople('perso', 'note2', 1, []),
      withPeople('perso', 'jean', 0, [jean])
    ])
    assert.deepEqual(
      rows.map(({ threadIds }) => threadIds),
      [['note1', 'note2'], ['jean']]
    )
  })

  test('jamais deux comptes ensemble', () => {
    const rows = groupByPeople([
      withPeople('perso', 'p', 2, [jean]),
      withPeople('pro', 'b', 1, [jean])
    ])
    assert.equal(rows.length, 2)
  })

  test('au plus MAX_CONVERSATION_THREADS fils par ligne', () => {
    const many = Array.from({ length: 60 }, (_item, index) =>
      withPeople('perso', `f${String(index)}`, 1000 - index, [jean])
    )
    const rows = groupByPeople(many)
    assert.deepEqual(
      rows.map(({ threadIds }) => threadIds.length),
      [50, 10]
    )
    assert.equal(rows[0]?.threadIds[0], 'f0')
  })

  test('clé et recherche Gmail', () => {
    const group = withPeople('perso', 'g', 1, [paul, jean])
    assert.equal(peopleKey(group), 'jean@x.fr,paul@y.fr')
    assert.equal(
      peopleSearch(peopleKey(group)),
      '{from:jean@x.fr to:jean@x.fr cc:jean@x.fr} {from:paul@y.fr to:paul@y.fr cc:paul@y.fr}'
    )
    const letter = withPeople('perso', 'l', 1, ['Le Monde <lettre@monde.fr>'], {
      isNewsletter: true
    })
    assert.equal(peopleKey(letter), 'de:lettre@monde.fr')
    assert.equal(peopleSearch('de:lettre@monde.fr'), 'from:lettre@monde.fr')
    assert.equal(peopleSearch(''), 'from:me to:me')
    assert.equal(peopleSearch('jean@x.fr,"pirate"} OR {x@y.fr'), null)
  })
})

describe('ligne de la liste', () => {
  test('les personnes, sans le compte lui-même, sans doublon', () => {
    const people = threadPeople(
      thread('perso', 'a', 1, {
        addresses: [
          'jean@exemple.fr',
          'Moi <moi@exemple.fr>',
          'Paul Martin <paul@exemple.fr>',
          'Jean Dupont <JEAN@exemple.fr>',
          'Moi <moi@exemple.fr>'
        ],
        correspondents: ['jean@exemple.fr', 'paul@exemple.fr']
      })
    )
    assert.deepEqual(people, [
      { name: 'Jean Dupont', email: 'jean@exemple.fr' },
      { name: 'Paul Martin', email: 'paul@exemple.fr' }
    ])
  })

  test('un message à soi-même : personne', () => {
    const own = thread('perso', 'a', 1, { addresses: ['moi@exemple.fr'], correspondents: [] })
    assert.deepEqual(threadPeople(own), [])
  })

  test('noms : un, deux, puis « et N autres »', () => {
    assert.equal(peopleLabel([]), '')
    assert.equal(peopleLabel(['Jean']), 'Jean')
    assert.equal(peopleLabel(['Jean', 'Paul']), 'Jean et Paul')
    assert.equal(peopleLabel(['Jean', 'Paul', 'Marie']), 'Jean, Paul et 1 autre')
    assert.equal(peopleLabel(['Jean', 'Paul', 'Marie', 'Luc']), 'Jean, Paul et 2 autres')
  })

  test('prénom dans une conversation à plusieurs', () => {
    assert.equal(firstName('Jean Dupont'), 'Jean')
    assert.equal(firstName('  Marie  '), 'Marie')
    assert.equal(firstName('jean.dupont@exemple.fr'), 'jean.dupont@exemple.fr')
  })

  test("couleur d'avatar stable, tirée de l'adresse", () => {
    assert.equal(avatarColor('jean@exemple.fr'), avatarColor('jean@exemple.fr'))
    assert.equal(avatarColor(' Jean@Exemple.fr '), avatarColor('jean@exemple.fr'))
    const colors = new Set<number>()
    for (let index = 0; index < 200; index++) {
      const color = avatarColor(`personne${String(index)}@exemple.fr`)
      assert.ok(Number.isInteger(color) && color >= 0 && color < MAIL_AVATAR_COLORS)
      colors.add(color)
    }
    // Les adresses se répartissent sur toute la palette.
    assert.equal(colors.size, MAIL_AVATAR_COLORS)
  })
})

describe('mergeMessages', () => {
  test('par date, sans doublon de Message-ID', () => {
    const messages = [
      { id: 'm3', date: 3, messageId: '<c@x>' },
      { id: 'm1', date: 1, messageId: '<a@x>' },
      { id: 'm2', date: 2, messageId: '<B@x>' },
      { id: 'm2bis', date: 2, messageId: '<b@x>' },
      { id: 'sans', date: 4, messageId: '' }
    ]
    const merged = mergeMessages(messages, ({ messageId }) => messageId)
    assert.deepEqual(
      merged.map(({ id }) => id),
      ['m1', 'm2', 'm3', 'sans']
    )
  })
})
