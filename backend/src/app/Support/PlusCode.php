<?php

declare(strict_types=1);

namespace App\Support;

/**
 * Open Location Code ("plus code"): a precise, free, offline label for any
 * spot on Earth, understood by Google Maps. Used for places with no street
 * address (common in many of our markets).
 *
 * encode() gives the 11-character code (~3 x 3.5 m), e.g. "6FR5F5C6+9MP";
 * short() drops the 4-character area prefix, e.g. "F5C6+9MP", which is how
 * Google shows it next to a town name.
 */
final class PlusCode
{
    private const ALPHABET = '23456789CFGHJMPQRVWX';

    public static function encode(float $latitude, float $longitude): string
    {
        $lat = max(-90.0, min(90.0, $latitude));
        $lng = $longitude;
        while ($lng < -180.0) {
            $lng += 360.0;
        }
        while ($lng >= 180.0) {
            $lng -= 360.0;
        }

        // 10 pair digits = 1/8000 degree; the 11th (grid) digit splits that
        // cell into 5 rows x 4 columns. Integer maths avoids float drift.
        $latUnits = (int) floor(round(($lat + 90.0) * 40000.0, 6));
        $lngUnits = (int) floor(round(($lng + 180.0) * 32000.0, 6));
        if ($lat >= 90.0) {
            $latUnits = 180 * 40000 - 1; // the north pole sits in the last row
        }

        $grid = self::ALPHABET[($latUnits % 5) * 4 + ($lngUnits % 4)];
        $latPairs = intdiv($latUnits, 5);
        $lngPairs = intdiv($lngUnits, 4);

        $pairs = '';
        for ($i = 0; $i < 5; $i++) {
            $pairs = self::ALPHABET[$latPairs % 20].self::ALPHABET[$lngPairs % 20].$pairs;
            $latPairs = intdiv($latPairs, 20);
            $lngPairs = intdiv($lngPairs, 20);
        }

        return substr($pairs, 0, 8).'+'.substr($pairs, 8).$grid;
    }

    /** The code without its area prefix ("F5C6+9MP"); pair it with a town name. */
    public static function short(float $latitude, float $longitude): string
    {
        return substr(self::encode($latitude, $longitude), 4);
    }
}
