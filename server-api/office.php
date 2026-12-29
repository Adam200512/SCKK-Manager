<?php
// Vizsgák, számlatömbök és kassza. Az api.php tölti be; a jogosultságot az auth.php már ellenőrizte,
// az actor_user_id mindig a belépett tag.

const DUPLICATE_KEY = 1062;

function memberName($db, $userId) {
    $stmt = $db->prepare("SELECT COALESCE(NULLIF(ic_name, ''), discord_username) FROM users WHERE id=?");
    $stmt->execute([$userId]);
    return $stmt->fetchColumn() ?: 'Ismeretlen';
}

function activeMembers($db) {
    return $db->query(
        "SELECT u.id, COALESCE(NULLIF(u.ic_name, ''), u.discord_username) AS name, u.rank
         FROM users u
         INNER JOIN (SELECT MIN(id) AS id FROM users GROUP BY discord_id) canonical_users ON canonical_users.id = u.id
         WHERE u.is_active = 1 ORDER BY name"
    )->fetchAll();
}

function deleteRow($db, $table, $id) {
    $stmt = $db->prepare("DELETE FROM $table WHERE id=?");
    $stmt->execute([$id]);
    if ($stmt->rowCount() === 0) respond(['success' => false, 'error' => 'Ez a tétel már nem létezik.'], 404);
    respond(['success' => true]);
}

// ── Vizsgák ──────────────────────────────────────────────────────────────────

// Kulcs => van-e gyakorlati vizsga. A nevek az app src/data/exams.js és electron/exam-pdf.cjs fájljában vannak.
const EXAM_TYPES = ['sofor' => true, 'ov_flotta' => false, 'ov_vizsga' => true, 'ov_ellenor' => true];

function examsList($db) {
    $exams = $db->query("SELECT * FROM exams ORDER BY exam_date DESC, id DESC")->fetchAll();
    respond(['success' => true, 'exams' => $exams, 'members' => activeMembers($db)]);
}

function examPart($body, $part, $label) {
    if (!is_bool($body["{$part}_passed"] ?? null)) badRequest("Add meg az eredményt: $label.");
    $score = ($body["{$part}_score"] ?? null) === null
        ? null : (int) inputNumber($body, "{$part}_score", "$label százaléka", 0, 100);
    return [$body["{$part}_passed"] ? 1 : 0, $score];
}

function examSave($db, $body) {
    $name = inputText($body, 'examinee_name', 'vizsgázó neve', 100);
    $date = inputDate($body, 'exam_date', 'vizsga időpontja', true, 'Y-m-d\TH:i');
    $type = inputChoice($body, 'exam_type', 'vizsga típusa', array_keys(EXAM_TYPES));
    $theory    = examPart($body, 'theory', 'elméleti vizsga');
    $practical = EXAM_TYPES[$type] ? examPart($body, 'practical', 'gyakorlati vizsga') : [null, null];
    $examiner  = $body['actor_user_id'];
    $db->prepare(
        "INSERT INTO exams (examinee_name, exam_date, exam_type, theory_passed, theory_score,
                            practical_passed, practical_score, examiner_id, examiner_name)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
    )->execute([$name, str_replace('T', ' ', $date), $type, ...$theory, ...$practical,
                $examiner, memberName($db, $examiner)]);
    $exam = $db->prepare("SELECT * FROM exams WHERE id=?");
    $exam->execute([$db->lastInsertId()]);
    respond(['success' => true, 'exam' => $exam->fetch()]);
}

// A saját könyvelését bárki törölheti, másét csak Igazgató
function examDelete($db, $body) {
    $allowed = $db->prepare(
        "SELECT 1 FROM exams e JOIN users u ON u.id=? WHERE e.id=? AND (e.examiner_id=u.id OR u.rank='Igazgató')");
    $allowed->execute([$body['actor_user_id'], $body['id'] ?? 0]);
    if (!$allowed->fetchColumn()) {
        respond(['success' => false, 'error' => 'Más vizsgáztató könyvelését csak Igazgató törölheti.'], 403);
    }
    deleteRow($db, 'exams', $body['id']);
}

// ── Számlatömbök ─────────────────────────────────────────────────────────────

function invoiceBooksList($db) {
    $books = $db->query(
        "SELECT b.id, b.user_id, b.book_number, UNIX_TIMESTAMP(b.issued_at) AS issued_at,
                UNIX_TIMESTAMP(b.archived_at) AS archived_at,
                COALESCE(NULLIF(u.ic_name, ''), u.discord_username) AS member_name,
                COUNT(e.id) AS entry_count, COALESCE(SUM(e.revenue), 0) AS revenue,
                COALESCE(SUM(e.invoice_count), 0) AS invoice_count, MAX(e.entry_date) AS last_entry_date
         FROM invoice_books b
         JOIN users u ON u.id = b.user_id
         LEFT JOIN invoice_entries e ON e.book_id = b.id
         GROUP BY b.id ORDER BY b.archived_at DESC, member_name"
    )->fetchAll();
    respond(['success' => true, 'members' => activeMembers($db), 'books' => array_map(fn($b) => [
        'revenue' => (float) $b['revenue'], 'invoice_count' => (int) $b['invoice_count'],
    ] + $b, $books)]);
}

function invoiceBookAdd($db, $body) {
    $number = inputText($body, 'book_number', 'számlatömb száma', 50);
    $userId = $body['member_id'] ?? 0;
    $member = $db->prepare("SELECT 1 FROM users WHERE id=?");
    $member->execute([$userId]);
    if (!$member->fetchColumn()) badRequest('Válassz tagot.');
    try {
        $db->prepare("INSERT INTO invoice_books (user_id, active_user_id, book_number, issued_by) VALUES (?, ?, ?, ?)")
           ->execute([$userId, $userId, $number, $body['actor_user_id']]);
    } catch (PDOException $e) {
        if ($e->errorInfo[1] !== DUPLICATE_KEY) throw $e;
        badRequest(str_contains($e->getMessage(), 'uniq_active')
            ? 'Ennek a tagnak már van aktív tömbje. Előbb archiváld.'
            : 'Ezzel a számmal már van tömb.');
    }
    respond(['success' => true]);
}

function invoiceBookArchive($db, $body) {
    $sql = empty($body['archived'])
        ? "UPDATE invoice_books SET active_user_id=user_id, archived_at=NULL WHERE id=?"
        : "UPDATE invoice_books SET active_user_id=NULL, archived_at=NOW() WHERE id=? AND archived_at IS NULL";
    try {
        $db->prepare($sql)->execute([$body['id'] ?? 0]);
    } catch (PDOException $e) {
        if ($e->errorInfo[1] !== DUPLICATE_KEY) throw $e;
        badRequest('A tagnak közben új aktív tömbje van, ezért ez nem állítható vissza.');
    }
    respond(['success' => true]);
}

function invoiceEntries($db, $body) {
    $stmt = $db->prepare(
        "SELECT e.id, e.entry_date, e.revenue, e.invoice_count,
                COALESCE(NULLIF(u.ic_name, ''), u.discord_username) AS created_by_name
         FROM invoice_entries e LEFT JOIN users u ON u.id = e.created_by
         WHERE e.book_id=? ORDER BY e.entry_date DESC, e.id DESC");
    $stmt->execute([$body['book_id'] ?? 0]);
    respond(['success' => true, 'entries' => $stmt->fetchAll()]);
}

function requireActiveBook($db, $bookId) {
    $stmt = $db->prepare("SELECT 1 FROM invoice_books WHERE id=? AND archived_at IS NULL");
    $stmt->execute([$bookId]);
    if (!$stmt->fetchColumn()) badRequest('Archivált tömb nem módosítható.');
}

function invoiceEntryAdd($db, $body) {
    $date    = inputDate($body, 'entry_date', 'leadás napja');
    $revenue = inputNumber($body, 'revenue', 'bevétel', 0, 9999999999, 2);
    $count   = inputNumber($body, 'invoice_count', 'számlák száma', 0, 1000000);
    requireActiveBook($db, $body['book_id'] ?? 0);
    $db->prepare("INSERT INTO invoice_entries (book_id, entry_date, revenue, invoice_count, created_by) VALUES (?, ?, ?, ?, ?)")
       ->execute([$body['book_id'], $date, $revenue, (int) $count, $body['actor_user_id']]);
    respond(['success' => true]);
}

function invoiceEntryDelete($db, $body) {
    $stmt = $db->prepare("SELECT book_id FROM invoice_entries WHERE id=?");
    $stmt->execute([$body['id'] ?? 0]);
    requireActiveBook($db, $stmt->fetchColumn() ?: 0);
    deleteRow($db, 'invoice_entries', $body['id']);
}

// ── Kassza ───────────────────────────────────────────────────────────────────

const CASH_IMAGE_MAX_BYTES = 4 * 1024 * 1024;

// A kért időszak tételei, és az egyenleg az időszak előtt
function cashList($db, $body) {
    $from = inputDate($body, 'from', 'időszak eleje');
    $to   = inputDate($body, 'to', 'időszak vége');
    $entries = $db->prepare(
        "SELECT c.id, c.kind, c.name, c.amount, c.entry_date, c.notes, i.entry_id IS NOT NULL AS has_image,
                COALESCE(NULLIF(u.ic_name, ''), u.discord_username) AS created_by_name
         FROM cash_entries c
         LEFT JOIN cash_images i ON i.entry_id = c.id
         LEFT JOIN users u ON u.id = c.created_by
         WHERE c.entry_date BETWEEN ? AND ? ORDER BY c.entry_date DESC, c.id DESC");
    $entries->execute([$from, $to]);
    $opening = $db->prepare(
        "SELECT COALESCE(SUM(IF(kind='income', amount, -amount)), 0) FROM cash_entries WHERE entry_date < ?");
    $opening->execute([$from]);
    respond([
        'success' => true,
        'opening' => (float) $opening->fetchColumn(),
        'entries' => array_map(fn($e) => ['amount' => (float) $e['amount']] + $e, $entries->fetchAll()),
    ]);
}

// image: hiányzik = marad a régi, null = törlés, egyébként base64 kép
function cashImageInput($body) {
    $data = is_string($body['image']) ? base64_decode($body['image'], true) : false;
    if ($data === false || strlen($data) > CASH_IMAGE_MAX_BYTES) badRequest('A kép hibás vagy túl nagy.');
    $mime = @getimagesizefromstring($data)['mime'] ?? '';
    if (!in_array($mime, ['image/jpeg', 'image/png', 'image/webp'], true)) badRequest('A kép formátuma nem támogatott.');
    return [$mime, $data];
}

function cashSave($db, $body) {
    $values = [
        inputChoice($body, 'kind', 'tétel fajtája', ['income', 'expense']),
        inputText($body, 'name', 'név', 100),
        inputNumber($body, 'amount', 'összeg', 0.01, 9999999999, 2),
        inputDate($body, 'entry_date', 'dátum'),
        inputText($body, 'notes', 'megjegyzés', 1000, false),
    ];
    $image = isset($body['image']) ? cashImageInput($body) : null;
    $id = $body['id'] ?? null;
    $db->beginTransaction();
    try {
        if ($id) {
            $exists = $db->prepare("SELECT 1 FROM cash_entries WHERE id=? FOR UPDATE");
            $exists->execute([$id]);
            if (!$exists->fetchColumn()) {
                $db->rollBack();
                respond(['success' => false, 'error' => 'Ez a tétel már nem létezik.'], 404);
            }
            $db->prepare("UPDATE cash_entries SET kind=?, name=?, amount=?, entry_date=?, notes=? WHERE id=?")
               ->execute([...$values, $id]);
        } else {
            $db->prepare("INSERT INTO cash_entries (kind, name, amount, entry_date, notes, created_by) VALUES (?, ?, ?, ?, ?, ?)")
               ->execute([...$values, $body['actor_user_id']]);
            $id = $db->lastInsertId();
        }
        if (array_key_exists('image', $body)) {
            $db->prepare("DELETE FROM cash_images WHERE entry_id=?")->execute([$id]);
            if ($image) {
                $db->prepare("INSERT INTO cash_images (entry_id, mime, data) VALUES (?, ?, ?)")->execute([$id, ...$image]);
            }
        }
        $db->commit();
    } catch (PDOException $e) {
        $db->rollBack();
        throw $e;
    }
    respond(['success' => true]);
}

function cashImage($db, $body) {
    $stmt = $db->prepare("SELECT mime, data FROM cash_images WHERE entry_id=?");
    $stmt->execute([$body['id'] ?? 0]);
    $image = $stmt->fetch();
    if (!$image) respond(['success' => false, 'error' => 'Ehhez a tételhez nincs kép.'], 404);
    respond(['success' => true, 'image' => "data:{$image['mime']};base64," . base64_encode($image['data'])]);
}

function cashDelete($db, $body) {
    deleteRow($db, 'cash_entries', $body['id'] ?? 0);
}
