import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Compass,
  Eye,
  EyeOff,
  ImagePlus,
  KeyRound,
  Loader2,
  LocateFixed,
  MapPin,
  ShieldCheck,
  Store,
  Trash2,
  Upload,
  UserCheck,
} from 'lucide-react';
import type { VendorRegistrationRecord, VendorRegistrationStatusPayload, VendorSession, VendorUser } from '../../app/types';
import { apiError, vendorApi } from '../../services/vendorApi';

interface NominatimSuggestion {
  place_id: number;
  display_name: string;
  lat: string;
  lon: string;
}

const STORE_IMAGE_TYPES = ['image/webp', 'image/jpeg', 'image/png'];
const STORE_IMAGE_MAX_BYTES = 2 * 1024 * 1024;
const SAN_JOSE_DEFAULT_LAT = 10.7424;
const SAN_JOSE_DEFAULT_LNG = 121.9406;

export const SUFFIX_OPTIONS = ['', 'Jr.', 'Sr.', 'II', 'III', 'IV', 'V'];

export function formatFullName(
  first: string,
  middle?: string | null,
  last?: string,
  sfx?: string | null
): string {
  return [first.trim(), (middle || '').trim(), (last || '').trim(), (sfx || '').trim()]
    .filter(Boolean)
    .join(' ');
}

export function parseFullName(fullName: string): {
  firstName: string;
  middleName: string;
  lastName: string;
  suffix: string;
} {
  const trimmed = (fullName || '').trim();
  if (!trimmed) {
    return { firstName: '', middleName: '', lastName: '', suffix: '' };
  }
  const suffixes = ['JR.', 'JR', 'SR.', 'SR', 'II', 'III', 'IV', 'V', 'VI'];
  const tokens = trimmed.split(/\s+/);
  let suffix = '';
  if (tokens.length > 1 && suffixes.includes(tokens[tokens.length - 1].toUpperCase())) {
    const raw = tokens.pop()!;
    const upper = raw.toUpperCase();
    if (upper === 'JR' || upper === 'JR.') suffix = 'Jr.';
    else if (upper === 'SR' || upper === 'SR.') suffix = 'Sr.';
    else suffix = upper;
  }
  if (tokens.length === 1) {
    return { firstName: tokens[0], middleName: '', lastName: '', suffix };
  }
  if (tokens.length === 2) {
    return { firstName: tokens[0], middleName: '', lastName: tokens[1], suffix };
  }
  const lastName = tokens.pop()!;
  const middleName = tokens.pop()!;
  const firstName = tokens.join(' ');
  return { firstName, middleName, lastName, suffix };
}

export interface VendorRegistrationFormProps {
  mode?: 'register' | 'resubmit';
  token?: string;
  initialUser?: VendorUser;
  initialRegistration?: VendorRegistrationRecord;
  onBack?: () => void;
  onRegistered?: (session: VendorSession) => void | Promise<void>;
  onResubmitted?: (payload: VendorRegistrationStatusPayload) => void | Promise<void>;
}

export const VendorRegistrationForm: React.FC<VendorRegistrationFormProps> = ({
  mode = 'register',
  token,
  initialUser,
  initialRegistration,
  onBack,
  onRegistered,
  onResubmitted,
}) => {
  const isResubmit = mode === 'resubmit';

  const initialApplicantNames = parseFullName(initialUser?.name ?? '');
  const [firstName, setFirstName] = useState(initialApplicantNames.firstName);
  const [middleName, setMiddleName] = useState(initialApplicantNames.middleName);
  const [lastName, setLastName] = useState(initialApplicantNames.lastName);
  const [suffix, setSuffix] = useState(initialApplicantNames.suffix);

  const [email, setEmail] = useState(initialUser?.email ?? '');
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [representativeTitle] = useState<'Owner' | 'Manager'>(
    initialRegistration?.representative_title ?? 'Owner'
  );
  const [storeName, setStoreName] = useState(initialRegistration?.store_name ?? '');

  const initialOwnerNames = parseFullName(initialRegistration?.owner_name ?? '');
  const [ownerFirstName, setOwnerFirstName] = useState(initialOwnerNames.firstName);
  const [ownerMiddleName, setOwnerMiddleName] = useState(initialOwnerNames.middleName);
  const [ownerLastName, setOwnerLastName] = useState(initialOwnerNames.lastName);
  const [ownerSuffix, setOwnerSuffix] = useState(initialOwnerNames.suffix);
  const [secNumber, setSecNumber] = useState(initialRegistration?.dti_sec_number ?? '');
  const [address, setAddress] = useState(initialRegistration?.address ?? '');
  const [latitude, setLatitude] = useState<number>(initialRegistration?.latitude ?? SAN_JOSE_DEFAULT_LAT);
  const [longitude, setLongitude] = useState<number>(initialRegistration?.longitude ?? SAN_JOSE_DEFAULT_LNG);

  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imageError, setImageError] = useState('');
  const [imagePreview, setImagePreview] = useState('');

  const [suggestions, setSuggestions] = useState<NominatimSuggestion[]>([]);
  const [searchingAddress, setSearchingAddress] = useState(false);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [reverseGeocoding, setReverseGeocoding] = useState(false);
  const [locatingGps, setLocatingGps] = useState(false);
  const [addressSource, setAddressSource] = useState<'typed' | 'map' | 'suggestion' | 'gps' | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const mapRef = useRef<HTMLDivElement>(null);
  const mapInstance = useRef<L.Map | null>(null);
  const markerRef = useRef<L.Marker | null>(null);
  const initialLatRef = useRef(latitude);
  const initialLngRef = useRef(longitude);
  const searchTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const suggestionContainerRef = useRef<HTMLDivElement>(null);

  // Keep owner details synced with registrant when role is Owner
  useEffect(() => {
    if (representativeTitle === 'Owner') {
      setOwnerFirstName(firstName);
      setOwnerMiddleName(middleName);
      setOwnerLastName(lastName);
      setOwnerSuffix(suffix);
    }
  }, [representativeTitle, firstName, middleName, lastName, suffix]);

  useEffect(() => {
    if (!mapRef.current) return;

    try {
      if ((mapRef.current as unknown as { _leaflet_id?: number })._leaflet_id) {
        delete (mapRef.current as unknown as { _leaflet_id?: number })._leaflet_id;
      }

      if (!mapInstance.current) {
        mapInstance.current = L.map(mapRef.current, {
          center: [initialLatRef.current, initialLngRef.current],
          zoom: 15,
          zoomControl: false,
        });

        L.control.zoom({ position: 'bottomright' }).addTo(mapInstance.current);

        const cartoKey = (import.meta.env.VITE_CARTO_BASEMAP_KEY as string | undefined) ?? '';
        const tileUrl = cartoKey
          ? `https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png?key=${encodeURIComponent(cartoKey)}`
          : 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';

        L.tileLayer(tileUrl, {
          attribution:
            '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
          subdomains: cartoKey ? 'abcd' : 'abc',
          maxZoom: 19,
        }).addTo(mapInstance.current);

        const pinIcon = L.divIcon({
          className: 'vendor-onboarding-pin',
          html: `
            <div style="
              background: linear-gradient(135deg, #1d4ed8 0%, #2563eb 100%);
              width: 24px;
              height: 24px;
              border-radius: 50%;
              border: 3px solid #ffffff;
              box-shadow: 0 0 14px rgba(37, 99, 235, 0.6), 0 0 0 4px rgba(37, 99, 235, 0.25);
              display: flex;
              align-items: center;
              justify-content: center;
              cursor: grab;
            ">
              <div style="width: 6px; height: 6px; background: #ffffff; border-radius: 50%;"></div>
            </div>
          `,
          iconSize: [24, 24],
          iconAnchor: [12, 12],
        });

        markerRef.current = L.marker([initialLatRef.current, initialLngRef.current], {
          icon: pinIcon,
          draggable: true,
        }).addTo(mapInstance.current);

        markerRef.current.on('dragend', () => {
          if (markerRef.current) {
            const pos = markerRef.current.getLatLng();
            const lat = parseFloat(pos.lat.toFixed(6));
            const lng = parseFloat(pos.lng.toFixed(6));
            setLatitude(lat);
            setLongitude(lng);
            void performReverseGeocode(lat, lng, 'map');
          }
        });

        mapInstance.current.on('click', (e: L.LeafletMouseEvent) => {
          if (markerRef.current) {
            markerRef.current.setLatLng(e.latlng);
            const lat = parseFloat(e.latlng.lat.toFixed(6));
            const lng = parseFloat(e.latlng.lng.toFixed(6));
            setLatitude(lat);
            setLongitude(lng);
            void performReverseGeocode(lat, lng, 'map');
          }
        });
      }
    } catch {
      // Fallback safely in headless test environments
    }

    const handleResize = () => {
      mapInstance.current?.invalidateSize();
    };
    window.addEventListener('resize', handleResize);
    return () => {
      window.removeEventListener('resize', handleResize);
      if (mapInstance.current) {
        mapInstance.current.remove();
        mapInstance.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (!imageFile) {
      setImagePreview('');
      return;
    }
    if (typeof URL.createObjectURL !== 'function') {
      setImagePreview('blob:preview');
      return;
    }
    const url = URL.createObjectURL(imageFile);
    setImagePreview(url);
    return () => {
      if (typeof URL.revokeObjectURL === 'function') URL.revokeObjectURL(url);
    };
  }, [imageFile]);

  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (suggestionContainerRef.current && !suggestionContainerRef.current.contains(e.target as Node)) {
        setShowSuggestions(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  const pickImage = (file?: File) => {
    if (!file) return;
    const problem = !STORE_IMAGE_TYPES.includes(file.type)
      ? 'Choose a WebP, JPG, or PNG image.'
      : file.size > STORE_IMAGE_MAX_BYTES
        ? 'The storefront photo must be 2 MB or smaller.'
        : '';
    if (problem) {
      setImageFile(null);
      setImageError(problem);
      return;
    }
    setImageError('');
    setImageFile(file);
  };

  const moveMapPin = (lat: number, lng: number) => {
    setLatitude(lat);
    setLongitude(lng);
    try {
      markerRef.current?.setLatLng([lat, lng]);
      mapInstance.current?.setView([lat, lng], 16, { animate: true });
    } catch {
      // Safe fallback
    }
  };

  const performReverseGeocode = async (lat: number, lng: number, source: 'map' | 'gps') => {
    try {
      setReverseGeocoding(true);
      const url = `https://nominatim.openstreetmap.org/reverse?lat=${lat}&lon=${lng}&format=json&addressdetails=1`;
      const res = await fetch(url, {
        headers: {
          'User-Agent': 'PRICE-Watch-DTI-Antique/1.0 (dti.gov.ph)',
          'Accept-Language': 'en-PH,en',
        },
      });
      if (res.ok) {
        const data = await res.json();
        if (data?.display_name) {
          setAddress(data.display_name);
          setAddressSource(source);
        }
      }
    } catch {
      // Offline or rate-limited fallback
    } finally {
      setReverseGeocoding(false);
    }
  };

  const handleAddressChange = (value: string) => {
    setAddress(value);
    setAddressSource('typed');
    if (searchTimeoutRef.current) clearTimeout(searchTimeoutRef.current);

    if (value.trim().length < 3) {
      setSuggestions([]);
      setShowSuggestions(false);
      return;
    }

    searchTimeoutRef.current = setTimeout(async () => {
      try {
        setSearchingAddress(true);
        const url = `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(
          value.trim()
        )}&format=json&limit=5&countrycodes=ph`;
        const res = await fetch(url, {
          headers: {
            'User-Agent': 'PRICE-Watch-DTI-Antique/1.0 (dti.gov.ph)',
            'Accept-Language': 'en-PH,en',
          },
        });
        if (res.ok) {
          const data: NominatimSuggestion[] = await res.json();
          setSuggestions(data);
          setShowSuggestions(data.length > 0);
        }
      } catch {
        // Offline fallback
      } finally {
        setSearchingAddress(false);
      }
    }, 450);
  };

  const handleSelectSuggestion = (sug: NominatimSuggestion) => {
    const lat = parseFloat(parseFloat(sug.lat).toFixed(6));
    const lng = parseFloat(parseFloat(sug.lon).toFixed(6));
    setAddress(sug.display_name);
    setAddressSource('suggestion');
    setShowSuggestions(false);
    moveMapPin(lat, lng);
  };

  const handleUseCurrentGps = () => {
    if (!navigator.geolocation) {
      setError('Location services are not supported by this browser. Drag the map pin to your establishment.');
      return;
    }
    setLocatingGps(true);
    setError('');
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const lat = parseFloat(position.coords.latitude.toFixed(6));
        const lng = parseFloat(position.coords.longitude.toFixed(6));
        moveMapPin(lat, lng);
        void performReverseGeocode(lat, lng, 'gps');
        setLocatingGps(false);
      },
      () => {
        setLocatingGps(false);
        setError('Could not read your GPS location. Please allow location access or drag the map pin manually.');
      },
      { enableHighAccuracy: true, timeout: 10_000 }
    );
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError('');

    if (!firstName.trim() || !lastName.trim()) {
      setError('Please provide your first name and last name.');
      return;
    }

    if (representativeTitle === 'Manager' && (!ownerFirstName.trim() || !ownerLastName.trim())) {
      setError('Please provide the registered owner’s first name and last name.');
      return;
    }

    if (!isResubmit) {
      if (password.length < 12) {
        setError('Password must contain at least 12 characters.');
        return;
      }
      if (password !== confirmation) {
        setError('Password confirmation does not match.');
        return;
      }
      if (!imageFile) {
        setError('Please upload a clear storefront photo of your establishment.');
        return;
      }
    }

    setSubmitting(true);
    try {
      const applicantFullName = formatFullName(firstName, middleName, lastName, suffix);
      const effectiveOwnerFullName = representativeTitle === 'Owner'
        ? applicantFullName
        : formatFullName(ownerFirstName, ownerMiddleName, ownerLastName, ownerSuffix);

      const effOwnerFirst = representativeTitle === 'Owner' ? firstName : ownerFirstName;
      const effOwnerMiddle = representativeTitle === 'Owner' ? middleName : ownerMiddleName;
      const effOwnerLast = representativeTitle === 'Owner' ? lastName : ownerLastName;
      const effOwnerSuffix = representativeTitle === 'Owner' ? suffix : ownerSuffix;

      const form = new FormData();
      form.append('name', applicantFullName);
      form.append('first_name', firstName.trim());
      if (middleName.trim()) form.append('middle_name', middleName.trim());
      form.append('last_name', lastName.trim());
      if (suffix.trim()) form.append('suffix', suffix.trim());

      if (!isResubmit) {
        form.append('email', email.trim().toLowerCase());
        form.append('password', password);
        form.append('password_confirmation', confirmation);
      }
      form.append('store_name', storeName.trim());
      form.append('owner_name', effectiveOwnerFullName || applicantFullName);
      form.append('owner_first_name', effOwnerFirst.trim());
      if (effOwnerMiddle.trim()) form.append('owner_middle_name', effOwnerMiddle.trim());
      form.append('owner_last_name', effOwnerLast.trim());
      if (effOwnerSuffix.trim()) form.append('owner_suffix', effOwnerSuffix.trim());
      form.append('representative_title', representativeTitle);
      if (secNumber.trim()) {
        form.append('dti_sec_number', secNumber.trim());
      }
      form.append('address', address.trim());
      form.append('latitude', String(latitude));
      form.append('longitude', String(longitude));
      if (imageFile) {
        form.append('image', imageFile);
      }

      if (isResubmit) {
        if (!token) throw new Error('Your session expired. Sign in again to resubmit.');
        const updated = await vendorApi.resubmitRegistration(token, form);
        await onResubmitted?.(updated);
      } else {
        const createdSession = await vendorApi.register(form);
        await onRegistered?.(createdSession);
      }
    } catch (requestError) {
      setError(apiError(requestError, 'Your establishment registration could not be submitted. Please check your details and try again.'));
    } finally {
      setSubmitting(false);
    }
  };

  const activePhotoUrl = imagePreview || initialRegistration?.image_path || '';

  return (
    <main className="vendor-register-shell">
      <div className="vendor-register-container">
        <header className="vendor-register-topbar">
          <div className="vendor-register-nav-row">
            {onBack ? (
              <button
                type="button"
                className="vendor-register-back-btn"
                onClick={onBack}
                aria-label={isResubmit ? 'Cancel editing' : 'Back to sign in'}
              >
                <ArrowLeft size={16} />
                <span>{isResubmit ? 'Cancel editing' : 'Back to sign in'}</span>
              </button>
            ) : (
              <div />
            )}
            <div className="vendor-reg-authority-badge">
              <ShieldCheck size={14} className="vendor-reg-badge-icon" />
              <span>Republic of the Philippines · DTI Antique</span>
            </div>
          </div>

          <div className="vendor-register-header-card">
            <div className="vendor-register-logo-container">
              <img src="/branding/dti-logo.png" alt="DTI Official Logo" className="vendor-register-logo" />
            </div>
            <div className="vendor-register-header-text">
              <span className="vendor-register-eyebrow">Official Regulatory Accreditation</span>
              <h1>{isResubmit ? 'Update & Resubmit Establishment Registration' : 'Vendor Account & Establishment Registration'}</h1>
              <p>
                {isResubmit
                  ? 'Update your establishment details, storefront photo, or map pin below and resubmit for DTI Antique verification.'
                  : 'Create your vendor credentials and submit your establishment profile for DTI Antique regulatory verification.'}
              </p>
            </div>
          </div>
        </header>

        {error && (
          <div role="alert" className="login-error-badge" style={{ marginBottom: '18px' }}>
            <AlertCircle size={18} style={{ flexShrink: 0 }} />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="vendor-register-card">
          <div className="vendor-register-grid">
            {/* Left Column: Account Credentials & Establishment Details */}
            <div className="vendor-register-column">
              <section className="vendor-register-section">
                <div className="vendor-register-section-head">
                  <span className="vendor-register-section-icon">
                    <UserCheck size={20} />
                  </span>
                  <div>
                    <h2>1. Account & Representative Details</h2>
                    <p>Your login credentials and establishment owner details</p>
                  </div>
                </div>

                <div className="vendor-register-fields">
                  <div className="form-group">
                    <span className="form-label">Applicant representative legal name *</span>
                    <div className="vendor-name-stack">
                      {/* Top row: First name and Middle name */}
                      <div className="vendor-name-row">
                        <div className="form-group" style={{ marginBottom: 0 }}>
                          <label className="form-label form-label-sm" htmlFor="vendor-reg-first-name">First name *</label>
                          <input
                            id="vendor-reg-first-name"
                            className="form-control"
                            required
                            autoComplete="given-name"
                            placeholder="e.g. Maria Clara"
                            value={firstName}
                            onChange={(e) => setFirstName(e.target.value)}
                          />
                        </div>

                        <div className="form-group" style={{ marginBottom: 0 }}>
                          <label className="form-label form-label-sm" htmlFor="vendor-reg-middle-name">Middle name</label>
                          <input
                            id="vendor-reg-middle-name"
                            className="form-control"
                            autoComplete="additional-name"
                            placeholder="e.g. Dela Cruz"
                            value={middleName}
                            onChange={(e) => setMiddleName(e.target.value)}
                          />
                        </div>
                      </div>

                      {/* Bottom row: Last name and Suffix */}
                      <div className="vendor-name-row vendor-name-row-bottom">
                        <div className="form-group" style={{ marginBottom: 0 }}>
                          <label className="form-label form-label-sm" htmlFor="vendor-reg-last-name">Last name *</label>
                          <input
                            id="vendor-reg-last-name"
                            className="form-control"
                            required
                            autoComplete="family-name"
                            placeholder="e.g. Santos"
                            value={lastName}
                            onChange={(e) => setLastName(e.target.value)}
                          />
                        </div>

                        <div className="form-group" style={{ marginBottom: 0 }}>
                          <label className="form-label form-label-sm" htmlFor="vendor-reg-suffix">Suffix</label>
                          <select
                            id="vendor-reg-suffix"
                            className="form-control"
                            value={suffix}
                            onChange={(e) => setSuffix(e.target.value)}
                          >
                            {SUFFIX_OPTIONS.map((opt) => (
                              <option key={opt} value={opt}>
                                {opt || 'None'}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                    </div>
                    <small className="vendor-field-hint">
                      Provide your legal name matching your government-issued ID (Middle name is your mother&apos;s maiden surname; leave blank if none).
                    </small>
                  </div>

                  <div className="form-group">
                    <label className="form-label" htmlFor="vendor-reg-email">Business email address *</label>
                    <input
                      id="vendor-reg-email"
                      type="email"
                      className="form-control"
                      required
                      disabled={isResubmit}
                      autoComplete="email"
                      placeholder="e.g. owner@antiquemart.com"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                    />
                  </div>

                  {!isResubmit && (
                    <div className="vendor-register-row-2">
                      <div className="form-group">
                        <label className="form-label" htmlFor="vendor-reg-password">Password *</label>
                        <div className="vendor-password-wrap">
                          <input
                            id="vendor-reg-password"
                            type={showPassword ? 'text' : 'password'}
                            className="form-control"
                            required
                            minLength={12}
                            autoComplete="new-password"
                            placeholder="At least 12 characters"
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                          />
                          <button
                            type="button"
                            className="vendor-password-eye"
                            aria-label={showPassword ? 'Hide password' : 'Show password'}
                            onClick={() => setShowPassword((prev) => !prev)}
                          >
                            {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                          </button>
                        </div>
                      </div>

                      <div className="form-group">
                        <label className="form-label" htmlFor="vendor-reg-confirm">Confirm password *</label>
                        <input
                          id="vendor-reg-confirm"
                          type={showPassword ? 'text' : 'password'}
                          className="form-control"
                          required
                          minLength={12}
                          autoComplete="new-password"
                          placeholder="Re-enter password"
                          value={confirmation}
                          onChange={(e) => setConfirmation(e.target.value)}
                        />
                      </div>
                    </div>
                  )}
                </div>
              </section>

              <section className="vendor-register-section">
                <div className="vendor-register-section-head">
                  <span className="vendor-register-section-icon">
                    <Store size={20} />
                  </span>
                  <div>
                    <h2>2. Establishment Profile & Storefront Photo</h2>
                    <p>Official trade name, registration number, and storefront image</p>
                  </div>
                </div>

                <div className="vendor-register-fields">
                  <div className="form-group">
                    <label className="form-label" htmlFor="vendor-reg-store-name">Store / business name *</label>
                    <input
                      id="vendor-reg-store-name"
                      className="form-control"
                      required
                      autoComplete="organization"
                      placeholder="e.g. Antique Quality Groceries"
                      value={storeName}
                      onChange={(e) => setStoreName(e.target.value)}
                    />
                  </div>

                  <div className="form-group">
                    <span className="form-label">Registered owner / proprietor *</span>
                    {representativeTitle === 'Owner' ? (
                      <div className="vendor-owner-synced-note">
                        <CheckCircle2 size={16} />
                        <span>
                          Registered owner matches applicant: <strong>{formatFullName(firstName, middleName, lastName, suffix) || '—'}</strong>
                        </span>
                      </div>
                    ) : (
                      <>
                        <div className="vendor-name-stack">
                          <div className="vendor-name-row">
                            <div className="form-group" style={{ marginBottom: 0 }}>
                              <label className="form-label form-label-sm" htmlFor="vendor-reg-owner-first">Owner first name *</label>
                              <input
                                id="vendor-reg-owner-first"
                                className="form-control"
                                required={representativeTitle === 'Manager'}
                                placeholder="e.g. Juan"
                                value={ownerFirstName}
                                onChange={(e) => setOwnerFirstName(e.target.value)}
                              />
                            </div>

                            <div className="form-group" style={{ marginBottom: 0 }}>
                              <label className="form-label form-label-sm" htmlFor="vendor-reg-owner-middle">Owner middle name</label>
                              <input
                                id="vendor-reg-owner-middle"
                                className="form-control"
                                placeholder="e.g. Protacio"
                                value={ownerMiddleName}
                                onChange={(e) => setOwnerMiddleName(e.target.value)}
                              />
                            </div>
                          </div>

                          <div className="vendor-name-row vendor-name-row-bottom">
                            <div className="form-group" style={{ marginBottom: 0 }}>
                              <label className="form-label form-label-sm" htmlFor="vendor-reg-owner-last">Owner last name *</label>
                              <input
                                id="vendor-reg-owner-last"
                                className="form-control"
                                required={representativeTitle === 'Manager'}
                                placeholder="e.g. Mercado"
                                value={ownerLastName}
                                onChange={(e) => setOwnerLastName(e.target.value)}
                              />
                            </div>

                            <div className="form-group" style={{ marginBottom: 0 }}>
                              <label className="form-label form-label-sm" htmlFor="vendor-reg-owner-suffix">Owner suffix</label>
                              <select
                                id="vendor-reg-owner-suffix"
                                className="form-control"
                                value={ownerSuffix}
                                onChange={(e) => setOwnerSuffix(e.target.value)}
                              >
                                {SUFFIX_OPTIONS.map((opt) => (
                                  <option key={opt} value={opt}>
                                    {opt || 'None'}
                                  </option>
                                ))}
                              </select>
                            </div>
                          </div>
                        </div>
                        <small className="vendor-field-hint">
                          Official proprietor name registered on DTI Certificate of Business Name Registration (BNRS) or SEC registration.
                        </small>
                      </>
                    )}
                  </div>

                  <div className="form-group">
                    <label className="form-label" htmlFor="vendor-reg-sec">SEC / DTI registration number (optional)</label>
                    <input
                      id="vendor-reg-sec"
                      className="form-control"
                      placeholder="e.g. DTI-ANT-2026-00123"
                      value={secNumber}
                      onChange={(e) => setSecNumber(e.target.value)}
                    />
                  </div>

                  <div className="form-group">
                    <label className="form-label" htmlFor="vendor-reg-photo">
                      Establishment storefront photo {isResubmit ? '' : '*'}
                    </label>
                    <div className="vendor-photo-box">
                      {activePhotoUrl ? (
                        <img src={activePhotoUrl} alt="Storefront preview" className="vendor-photo-preview-img" />
                      ) : (
                        <div className="vendor-photo-placeholder">
                          <ImagePlus size={26} />
                          <span>Upload a clear photo showing your establishment&apos;s exterior signage.</span>
                        </div>
                      )}
                    </div>
                    <div className="vendor-photo-actions">
                      <label className="btn btn-secondary btn-sm vendor-photo-upload-label">
                        <Upload size={15} />
                        <span>{imageFile || initialRegistration?.image_path ? 'Replace storefront photo' : 'Choose storefront photo'}</span>
                        <input
                          id="vendor-reg-photo"
                          type="file"
                          accept={STORE_IMAGE_TYPES.join(',')}
                          onChange={(e) => {
                            pickImage(e.target.files?.[0]);
                            e.target.value = '';
                          }}
                        />
                      </label>
                      {imageFile && (
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => {
                            setImageFile(null);
                            setImageError('');
                          }}
                        >
                          <Trash2 size={15} />
                          <span>Remove</span>
                        </button>
                      )}
                    </div>
                    {imageError && <p role="alert" className="vendor-inline-error">{imageError}</p>}
                    <small className="vendor-field-hint">WebP, JPG, or PNG up to 2 MB. Required for DTI Admin review.</small>
                  </div>
                </div>
              </section>
            </div>

            {/* Right Column: Address & GIS Storefront Location */}
            <div className="vendor-register-column">
              <section className="vendor-register-section">
                <div className="vendor-register-section-head">
                  <span className="vendor-register-section-icon">
                    <Compass size={20} />
                  </span>
                  <div>
                    <h2>3. Store Location & GIS Map Pin</h2>
                    <p>Enter your address and pin your exact storefront in San Jose de Buenavista</p>
                  </div>
                </div>

                <div className="vendor-register-fields">
                  <div className="form-group" ref={suggestionContainerRef} style={{ position: 'relative' }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
                      <label className="form-label" htmlFor="vendor-reg-address" style={{ marginBottom: 0 }}>
                        Business address *
                      </label>
                      {addressSource === 'map' && (
                        <span className="vendor-source-pill">
                          <MapPin size={12} /> Resolved from map pin
                        </span>
                      )}
                      {addressSource === 'gps' && (
                        <span className="vendor-source-pill">
                          <LocateFixed size={12} /> Resolved from GPS
                        </span>
                      )}
                      {addressSource === 'suggestion' && (
                        <span className="vendor-source-pill">
                          <CheckCircle2 size={12} /> Matched location
                        </span>
                      )}
                    </div>

                    <div style={{ position: 'relative', marginTop: '6px' }}>
                      <textarea
                        id="vendor-reg-address"
                        className="form-control"
                        required
                        rows={3}
                        placeholder="Type street / barangay in San Jose de Buenavista, Antique, or drag the map pin..."
                        value={address}
                        onChange={(e) => handleAddressChange(e.target.value)}
                        onFocus={() => {
                          if (suggestions.length > 0) setShowSuggestions(true);
                        }}
                      />
                      {(searchingAddress || reverseGeocoding) && (
                        <span className="vendor-address-spinner" title="Resolving location...">
                          <Loader2 size={16} className="login-button-spinner" />
                        </span>
                      )}
                    </div>

                    {showSuggestions && suggestions.length > 0 && (
                      <ul className="vendor-address-suggestions" role="listbox">
                        {suggestions.map((sug) => (
                          <li
                            key={sug.place_id}
                            role="option"
                            aria-selected={false}
                            className="vendor-address-suggestion-item"
                            onClick={() => handleSelectSuggestion(sug)}
                          >
                            <MapPin size={14} style={{ flexShrink: 0, color: 'var(--dti-blue)' }} />
                            <span>{sug.display_name}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                    <small className="vendor-field-hint">
                      Click or drag the blue pin on the map below to set your exact storefront coordinates.
                    </small>
                  </div>

                  <div className="vendor-gps-toolbar">
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={handleUseCurrentGps}
                      disabled={locatingGps}
                    >
                      <LocateFixed size={15} />
                      <span>{locatingGps ? 'Locating your store…' : 'Use my current GPS location'}</span>
                    </button>
                  </div>

                  <div className="vendor-map-frame-wrap">
                    <div
                      ref={mapRef}
                      className="vendor-registration-map"
                      aria-label="Interactive establishment location map"
                    />
                  </div>

                  <div className="vendor-coords-card">
                    <div className="vendor-coords-row">
                      <div>
                        <label htmlFor="vendor-reg-lat">Latitude</label>
                        <input
                          id="vendor-reg-lat"
                          type="number"
                          step="any"
                          min={-90}
                          max={90}
                          className="form-control"
                          value={latitude}
                          onChange={(e) => {
                            const val = parseFloat(e.target.value);
                            if (!Number.isNaN(val)) moveMapPin(val, longitude);
                          }}
                        />
                      </div>
                      <div>
                        <label htmlFor="vendor-reg-lng">Longitude</label>
                        <input
                          id="vendor-reg-lng"
                          type="number"
                          step="any"
                          min={-180}
                          max={180}
                          className="form-control"
                          value={longitude}
                          onChange={(e) => {
                            const val = parseFloat(e.target.value);
                            if (!Number.isNaN(val)) moveMapPin(latitude, val);
                          }}
                        />
                      </div>
                    </div>
                  </div>
                </div>
              </section>
            </div>
          </div>

          <footer className="vendor-register-footer">
            <div className="vendor-register-notice">
              <ShieldCheck size={18} />
              <span>
                DTI Antique will review your establishment details, photo, and map pin. Once approved, you can sign in normally to the Vendor Portal.
              </span>
            </div>
            <div className="vendor-register-actions">
              {onBack && (
                <button type="button" className="btn btn-secondary" onClick={onBack} disabled={submitting}>
                  Cancel
                </button>
              )}
              <button type="submit" className="btn btn-primary" disabled={submitting}>
                <KeyRound size={16} />
                <span>
                  {submitting
                    ? isResubmit
                      ? 'Resubmitting…'
                      : 'Submitting registration…'
                    : isResubmit
                      ? 'Resubmit for DTI Review'
                      : 'Submit Registration for Review'}
                </span>
              </button>
            </div>
          </footer>
        </form>
      </div>
    </main>
  );
};
