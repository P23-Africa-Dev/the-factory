<?php

declare(strict_types=1);

namespace App\Http\Requests\FieldActivity;

use App\Http\Requests\Concerns\ResolvesCompanyContextId;
use Illuminate\Foundation\Http\FormRequest;

/** Start or end a field trip. Position is optional: a trip may start while GPS is still locking on. */
class StartFieldTripRequest extends FormRequest
{
    use ResolvesCompanyContextId;

    public function authorize(): bool
    {
        return true;
    }

    protected function prepareForValidation(): void
    {
        $this->merge([
            'company_id' => $this->resolveCompanyContextId($this->input('company_id')),
        ]);
    }

    public function rules(): array
    {
        return [
            'company_id' => ['nullable', 'integer', 'exists:companies,id'],
            'client_trip_id' => ['nullable', 'uuid'],
            'latitude' => ['nullable', 'numeric', 'between:-90,90', 'required_with:longitude'],
            'longitude' => ['nullable', 'numeric', 'between:-180,180', 'required_with:latitude'],
            'accuracy_meters' => ['nullable', 'numeric', 'min:0'],
            'recorded_at' => ['nullable', 'date'],
            // Started from the map toward a place ("Trip to Ikeja City Mall").
            'destination' => ['nullable', 'array'],
            'destination.name' => ['required_with:destination', 'string', 'max:160'],
            'destination.address' => ['nullable', 'string', 'max:255'],
            'destination.latitude' => ['required_with:destination', 'numeric', 'between:-90,90'],
            'destination.longitude' => ['required_with:destination', 'numeric', 'between:-180,180'],
        ];
    }
}
