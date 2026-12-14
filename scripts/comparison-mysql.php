<?php
declare(strict_types=1);

// CLI only. Neither this program nor the connection settings belong in public_html.
if (PHP_SAPI !== 'cli') {
    exit(1);
}

function connectDatabase(): PDO
{
    $config = @parse_ini_file(dirname(__DIR__) . '/.env', false, INI_SCANNER_RAW);
    foreach (['DB_HOST', 'DB_DATABASE', 'DB_USERNAME', 'DB_PASSWORD'] as $key) {
        if (!is_array($config) || !array_key_exists($key, $config)) {
            throw new RuntimeException("Ontbrekende configuratie voor $key in .env.");
        }
    }
    $dsn = "mysql:host={$config['DB_HOST']};dbname={$config['DB_DATABASE']};charset=utf8mb4";
    if (isset($config['DB_PORT'])) {
        $dsn .= ';port=' . (int) $config['DB_PORT'];
    }
    return new PDO($dsn, $config['DB_USERNAME'], $config['DB_PASSWORD'], [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_EMULATE_PREPARES => false,
        PDO::ATTR_STRINGIFY_FETCHES => false,
    ]);
}

function insertRows(PDO $db, string $table, array $columns, array $rows, array $updateColumns = []): void
{
    $tuple = '(' . implode(',', array_fill(0, count($columns), '?')) . ')';
    $suffix = '';
    if ($updateColumns) {
        $updates = array_map(fn($column) => "$column=VALUES($column)", $updateColumns);
        $suffix = ' ON DUPLICATE KEY UPDATE ' . implode(',', $updates);
    }
    foreach (array_chunk($rows, 200) as $chunk) {
        $sql = "INSERT INTO $table (" . implode(',', $columns) . ') VALUES '
             . implode(',', array_fill(0, count($chunk), $tuple)) . $suffix;
        $db->prepare($sql)->execute(array_merge(...$chunk));
    }
}

function importCatalogue(PDO $db, array $data): void
{
    if (empty($data['motors']) || empty($data['years']) || empty($data['date'])) {
        throw new RuntimeException('De import bevat geen volledige RDW-selectie.');
    }
    $schema = file_get_contents(__DIR__ . '/comparison-schema.sql');
    foreach (explode(';', $schema) as $statement) {
        if (trim($statement) !== '') {
            $db->exec($statement);
        }
    }
    $db->beginTransaction();
    insertRows($db, 'motor', ['id','make','model','spec'], $data['motors'], ['make','model','spec']);
    // These are the current technical snapshot and current public offer links. Prices remain historical records.
    $db->exec('DELETE FROM published_offer');
    $db->exec('DELETE FROM motor_year');
    insertRows($db, 'motor_year', ['motor_id','year','registrations','mass','liters','kwh','braked_min','braked_max','unbraked_min','unbraked_max'], $data['years']);
    insertRows($db, 'motor_year_evidence', ['motor_id','year','braked_known','unbraked_known'], $data['towCoverage'] ?? []);
    insertRows($db, 'example', ['id','record'], $data['historicalExamples'], ['id']);
    insertRows($db, 'example', ['id','record'], $data['examples'], ['record']);
    $priceColumns = ['url_hash','url','observed_on','provider','example_id','motor_id','year','price_eur','odometer_km','record'];
    foreach (['historicalPrices','prices'] as $source) {
        $prices = [];
        foreach ($data[$source] as $row) {
            $prices[] = [hash('sha256', $row[0]), ...$row];
        }
        $updates = $source === 'historicalPrices' ? ['url_hash'] : array_slice($priceColumns, 3);
        insertRows($db, 'price_observation', $priceColumns, $prices, $updates);
    }
    $links = [];
    foreach ($data['published'] as $index => [$url, $day]) {
        $links[] = [$index, hash('sha256', $url), $day];
    }
    insertRows($db, 'published_offer', ['position_index','url_hash','observed_on'], $links);
    insertRows($db, 'comparison_meta', ['id','snapshot_date'], [[1,$data['date']]], ['snapshot_date']);
    $db->commit();
}

function exportCatalogue(PDO $db): array
{
    // One coherent snapshot even while another importer is publishing.
    $db->exec('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
    $db->beginTransaction();
    $day = $db->query('SELECT snapshot_date FROM comparison_meta WHERE id=1')->fetchColumn();
    if (!$day) {
        throw new RuntimeException('Importeer eerst de vergelijkingsgegevens.');
    }
    $catalogue = [];
    $query = $db->query('SELECT m.id,m.make,m.model,m.spec FROM motor m
        WHERE EXISTS (SELECT 1 FROM motor_year y WHERE y.motor_id=m.id) ORDER BY m.make,m.model,m.id');
    foreach ($query as [$id, $make, $model, $spec]) {
        $catalogue[$id] = [$id, $make, $model, json_decode($spec, true, flags: JSON_THROW_ON_ERROR), []];
    }
    $query = $db->query('SELECT y.motor_id,y.year,registrations,mass,liters,kwh,braked_min,braked_max,unbraked_min,unbraked_max,
        braked_known,unbraked_known FROM motor_year y LEFT JOIN motor_year_evidence e USING(motor_id,year) ORDER BY y.motor_id,y.year');
    while ($row = $query->fetch(PDO::FETCH_NUM)) {
        $id = array_shift($row);
        $catalogue[$id][4][] = $row;
    }
    $offers = [];
    $query = $db->query('SELECT p.* FROM published_offer o JOIN price_observation p
        ON o.url_hash=p.url_hash AND o.observed_on=p.observed_on ORDER BY o.position_index');
    while ($row = $query->fetch(PDO::FETCH_ASSOC)) {
        $record = json_decode($row['record'], true, flags: JSON_THROW_ON_ERROR);
        $offers[] = ['id'=>'stock-' . substr($row['url_hash'], 0, 16), 'motor'=>$row['motor_id'], 'year'=>$row['year'],
            'source'=>$row['provider'], 'title'=>$record['title'], 'price'=>$row['price_eur'], 'km'=>$row['odometer_km'], 'url'=>$row['url'],
            'date'=>$row['observed_on'], 'braked'=>$record['braked'], 'unbraked'=>$record['unbraked']]
            + (isset($record['image']) ? ['image'=>$record['image']] : [])
            + (isset($record['vehicle']) ? ['vehicle'=>$record['vehicle']] : []);
    }
    $db->commit();
    return ['date'=>$day, 'motors'=>array_values($catalogue), 'offers'=>$offers];
}

try {
    $db = connectDatabase();
    $mode = $argv[1] ?? '';
    if ($mode === 'import') {
        $data = json_decode(stream_get_contents(STDIN), true, flags: JSON_THROW_ON_ERROR);
        $locked = $db->query("SELECT GET_LOCK(SHA2(CONCAT(DATABASE(), '/autokeuze/import'),256),60)")->fetchColumn();
        if ((int) $locked !== 1) {
            throw new RuntimeException('Een andere import heeft de database nog in gebruik.');
        }
        importCatalogue($db, $data);
        unset($data);
    } elseif ($mode !== 'export') {
        throw new RuntimeException('Kies import of export.');
    }
    echo json_encode(exportCatalogue($db), JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
} catch (Throwable $exception) {
    if (isset($db) && $db->inTransaction()) {
        $db->rollBack();
    }
    // A PDO error can contain account names or record contents. Log only the error code.
    $reason = $exception instanceof PDOException ? 'SQLSTATE ' . $exception->getCode() : $exception->getMessage();
    fwrite(STDERR, "MySQL-vergelijking mislukt: $reason\n");
    exit(1);
}
