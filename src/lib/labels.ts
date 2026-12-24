/** German labels of the dashboard. */
export const stageLabels: Record<string, string> = {
  starting: 'Wird gestartet',
  running: 'Läuft',
  'awaiting-approval': 'Wartet auf Freigabe im Manager',
  retry: 'Wiederholung geplant',
  queued: 'In Warteschlange',
  'awaiting-grant': 'Wartet auf harness:ready',
  'awaiting-subscription-approval': 'Wartet auf Freigabe: Lauf über das Claude-Abo-Tageslimit',
  refused: 'Start abgelehnt',
  blocked: 'Blockiert',
  'awaiting-pr': 'PR wartet auf Review',
  failed: 'Fehlgeschlagen',
  closed: 'Erledigt',
};
export const groupLabels = {
  active: 'Läuft',
  waiting: 'In Warteschlange',
  person: 'Wartet auf dich',
  predecessor: 'Wartet auf Vorgänger',
  stuck: 'Blockiert / fehlgeschlagen',
  done: 'Erledigt (24 h)',
} as const;
export const phaseLabels: Record<string, string> = {
  starting: 'startet',
  'awaiting-approval': 'wartet auf Freigabe',
  authorizing: 'autorisiert',
  running: 'arbeitet',
  publishing: 'veröffentlicht',
  completed: 'abgeschlossen',
  cancelled: 'abgebrochen',
};
/** Fixed codes the broker reports, explained. Unknown codes are shown as they are. */
export const reasonLabels: Record<string, string> = {
  GITHUB_HTTP_403: 'GitHub verweigert (meist Rate-Limit der App-Installation erschöpft)',
  GITHUB_HTTP_404: 'GitHub: nicht gefunden',
  GITHUB_HTTP_502: 'GitHub vorübergehend nicht erreichbar',
  OPERATION_FAILED: 'Abgleich fehlgeschlagen',
  TEMPORAL_NOT_ENABLED: 'Repository nutzt nicht die Temporal-Laufzeit',
  READY_APPROVAL_REQUIRED: 'harness:ready muss von einer berechtigten Person gesetzt werden',
  EXECUTOR_WRAPPER_RELEASE_MISMATCH:
    'Wrapper-Release passt nicht zur Laufzeit (Rollout über den SF Manager nötig)',
  EXECUTOR_INFRASTRUCTURE_FAILURE: 'Runner oder Workspace konnte nicht vorbereitet werden',
  RETAINED_RELEASE_EXPIRED: 'Lauf auf altem Release nach Ablauf beendet',
  PROVIDER_EXHAUSTED: 'Kein Konto verfügbar (kostet keinen Versuch)',
  CHECK_FAILED: 'Unabhängige Validierung: Checks fehlgeschlagen',
  NO_PUBLISHABLE_CHANGES: 'Worker hat keine Änderungen erzeugt',
  VALIDATION_SETUP_FAILED: 'Validierungsumgebung konnte nicht aufgesetzt werden',
  QUEUE_VIEW_FAILED: 'Queue-Ansicht konnte nicht berechnet werden',
};
export const errorLabels: Record<string, string> = {
  RUNTIME_UNREACHABLE: 'Die Factory-Laufzeit ist nicht erreichbar.',
  RUNTIME_UNAUTHORIZED: 'Die Laufzeit lehnt das Monitor-Token ab (FACTORY_MONITOR_TOKEN prüfen).',
  RUNTIME_QUEUE_UNSUPPORTED: 'Die laufende Factory-Version bietet die Queue-Ansicht noch nicht an.',
  RUNTIME_ANALYTICS_UNSUPPORTED:
    'Die laufende Factory-Version bietet die Kosten-Analyse noch nicht an.',
  RUNTIME_METRICS_UNSUPPORTED: 'Die laufende Factory-Version bietet die Metriken noch nicht an.',
  RUNTIME_TIMELINE_UNSUPPORTED: 'Die laufende Factory-Version bietet die Zeitleiste noch nicht an.',
  TIMELINE_ISSUE_NOT_FOUND: 'Dieses Issue gibt es im Repository nicht.',
  TIMELINE_UNKNOWN_REPOSITORY: 'Dieses Repository wird von der Factory nicht betreut.',
  RUNTIME_INTERVENTIONS_UNSUPPORTED:
    'Die laufende Factory-Version bietet die Eingriffsquote noch nicht an.',
  RUNTIME_ACCEPTANCE_UNSUPPORTED: 'Die laufende Factory-Version bietet die Abnahmen noch nicht an.',
  RUNTIME_OPS_UNSUPPORTED: 'Die laufende Factory-Version bietet das Ops-Audit-Log noch nicht an.',
  RUNTIME_INVALID_RESPONSE: 'Die Laufzeit hat eine unerwartete Antwort geliefert.',
  RUNTIME_URL_INSECURE:
    'FACTORY_RUNTIME_URL muss HTTPS sein (außer runtime-broker im internen Netz).',
  RUNTIME_FAILED: 'Die Laufzeit hat mit einem Fehler geantwortet.',
};
