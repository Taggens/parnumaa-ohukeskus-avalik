"""Decide whether an independent GitHub workflow event should catch up a feed."""
import argparse
from datetime import datetime, timezone
import json
from pathlib import Path

RECOVERY_SECONDS = 25 * 60


def needs_refresh(name, data, now):
    if not isinstance(data, dict):
        return True
    if name == 'warnings':
        if (data.get('schema') != 'official-warnings-v1' or data.get('status') != 'ok'
                or not isinstance(data.get('items'), list)):
            return True
        try:
            checked = datetime.fromisoformat(data['checked_at_utc'])
            if checked.utcoffset() is None:
                return True
            stamp = checked.timestamp()
        except (KeyError, ValueError, TypeError, OverflowError):
            return True
    elif name == 'radar':
        stamp = data.get('frame')
        if type(stamp) is not int or not isinstance(data.get('image'), str) or not data['image'].strip():
            return True
    else:
        raise ValueError(f'Unknown feed: {name}')
    age = now - stamp
    # Match the warning view's tolerance for minor clock skew, but don't
    # postpone a refresh because an invalid snapshot is well into the future.
    return age < -60 or age >= RECOVERY_SECONDS


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('feed', choices=('warnings', 'radar'))
    parser.add_argument('path', type=Path)
    args = parser.parse_args()
    try:
        data = json.loads(args.path.read_text(encoding='utf-8'))
    except (OSError, ValueError):
        data = None
    print('true' if needs_refresh(args.feed, data, datetime.now(timezone.utc).timestamp()) else 'false')


if __name__ == '__main__':
    main()
