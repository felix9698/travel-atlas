import type { HolidayId, MessageId } from '../../../shared/api.ts'
import type { Foreign, ServerWords } from '../../i18n/index.ts'

// Register inside each chunk so a direct import retry with ?again= also registers the names.
export const labels = new Map<Foreign,Record<HolidayId,string>>()

// Reuse a matching sentence when an older response has only a code.
type Details=Pick<ServerWords,Exclude<MessageId,`source.${string}`> |
  'code.NOT_IMPLEMENTED'|'code.NETWORK'|'code.ABORTED'|'code.INTERNAL_ERROR'>

export function withDefaults(text:Details):ServerWords {
  return {
    ...text,
    'code.LOCATION_BUSY':text['location.busy'],
    'code.LOCATION_CHANGED':text['location.changed'],
    'code.LOCATION_INVALID':text['location.invalid'],
    'code.LOCATION_COPY_FAILED':text['location.copyFailed'],
    'code.LOCATION_SOURCE_FAILED':text['location.sourceFailed'],
    'code.LOCATION_COMMIT_FAILED':text['location.commitFailed'],
    'code.PICKER_FAILED':text['location.pickerFailed'],
    'code.BAD_REQUEST':text['request.invalidJson'],
    'code.NOT_FOUND':text['request.notFound'],
    'code.DERIVATIVE_MISSING':text['media.derivativeMissing'],
    'code.METHOD_NOT_ALLOWED':text['request.method'],
    'code.ORIGIN_DENIED':text['request.origin'],
    'code.HOST_DENIED':text['request.localAddress'],
    'code.HEADER_DENIED':text['request.clientHeader'],
    'code.REV_CONFLICT':text['archive.revisionConflict'],
    'code.COPY_CONFLICT':text['archive.copiesChanged'],
    'code.EXISTS':text['archive.idExists'],
    'code.BUILD_MISMATCH':text['request.buildMismatch'],
    'code.STALE_DRAFT':text['draft.stale'],
    'code.MEDIA_PENDING':text['media.syncPending'],
    'code.QUOTE_CHANGED':text['flights.quoteChanged'],
    'code.TOO_LARGE':text['request.tooLarge'],
    'code.UNSUPPORTED_MEDIA':text['media.unsupported'],
    'code.VALIDATION_FAILED':text['request.invalidInput'],
    'code.KEY_MISSING':text['key.missing'],
    'code.KEY_INVALID':text['key.invalid'],
    'code.QUOTA_EXCEEDED':text['provider.quotaExceeded'],
    'code.RATE_LIMITED':text['provider.rateLimited'],
    'code.WRITE_FAILED':text['file.writeFailed'],
    'code.HISTORY_FAILED':text['history.writeFailed'],
    'code.OFFLINE':text['provider.offline'],
    'code.ARCHIVE_MISSING':text['archive.missing'],
    'code.ARCHIVE_UNAVAILABLE':text['archive.checkSync'],
    'code.FILE_LOCKED':text['file.inUse'],
    'code.NO_SPACE':text['file.noSpace'],
    'code.PROVIDER_ERROR':text['provider.failed'],
    'code.BAD_RESPONSE':text['provider.badResponse'],
    'code.TIMEOUT':text['provider.queryTimeout']
  }
}
