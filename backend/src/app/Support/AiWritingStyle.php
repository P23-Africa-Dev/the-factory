<?php

declare(strict_types=1);

namespace App\Support;

/**
 * House style for any text the AI writes for people (replies, summaries,
 * emails, plans). Dash separators make the product read as machine-written.
 */
final class AiWritingStyle
{
    public const RULE = 'Writing style: never use em dashes, en dashes or hyphens to separate clauses, titles or items '
        .'(no " — ", " – " or " - "). Use a full stop, comma, colon or parentheses instead, and "to" for ranges '
        .'(for example "9 AM to 5 PM"). Hyphens inside words such as "follow-up" are fine.';

    public static function apply(string $systemPrompt): string
    {
        if (str_contains($systemPrompt, self::RULE)) {
            return $systemPrompt;
        }

        return rtrim($systemPrompt)."\n\n".self::RULE;
    }
}
