"use client";

import React from "react";
import { Loader2, PlusIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { AddPopupVenueActionResult } from "@/lib/actions/popup-venue";
import {
  MAX_VENUE_ADDRESS_LENGTH,
  MAX_VENUE_NAME_LENGTH,
  type VenueOption,
} from "@/lib/popup-venue-shared";

export type AddPopupVenueAction = (input: {
  name: string;
  address: string;
}) => Promise<AddPopupVenueActionResult>;

interface PopupVenueDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  action: AddPopupVenueAction;
  /** Called with the venue to select once it has been added or found. */
  onVenueReady: (venue: VenueOption) => void;
}

type FieldErrors = { name?: string; address?: string; form?: string };

/**
 * Add a pop-up venue without leaving shift creation. Each venue keeps its own
 * Location row, so past shifts at other venues keep their name and address.
 */
export function PopupVenueDialog({
  open,
  onOpenChange,
  action,
  onVenueReady,
}: PopupVenueDialogProps) {
  const [name, setName] = React.useState("");
  const [address, setAddress] = React.useState("");
  const [errors, setErrors] = React.useState<FieldErrors>({});
  const [pending, startTransition] = React.useTransition();
  const nameRef = React.useRef<HTMLInputElement>(null);
  const addressRef = React.useRef<HTMLInputElement>(null);

  // Editing a field clears its message, and any form-level one.
  const clearError = (field: "name" | "address") =>
    setErrors((current) => ({
      ...current,
      [field]: undefined,
      form: undefined,
    }));

  const handleOpenChange = (next: boolean) => {
    if (pending) return;
    if (!next) {
      setName("");
      setAddress("");
      setErrors({});
    }
    onOpenChange(next);
  };

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    // The dialog is portalled, but React still bubbles the submit to the
    // shift form it sits inside. Keep it from submitting that form too.
    event.stopPropagation();

    const nextErrors: FieldErrors = {};
    if (!name.trim()) nextErrors.name = "Enter the venue's name.";
    if (!address.trim())
      nextErrors.address = "Enter the address volunteers should go to.";
    setErrors(nextErrors);
    if (nextErrors.name) return nameRef.current?.focus();
    if (nextErrors.address) return addressRef.current?.focus();

    startTransition(async () => {
      let result: AddPopupVenueActionResult;
      try {
        result = await action({ name, address });
      } catch {
        result = { status: "error" };
      }

      switch (result.status) {
        case "created":
        case "existing": {
          const { venue } = result;
          onVenueReady(venue);
          toast.success(
            result.status === "created"
              ? `Added ${venue.name}`
              : result.reenabled
                ? `Re-enabled ${venue.name}`
                : `${venue.name} was already a venue, so it's selected`
          );
          setName("");
          setAddress("");
          setErrors({});
          onOpenChange(false);
          return;
        }
        case "name_taken":
          setErrors({
            name: `There's already a venue with this name at ${result.existingAddress}. Add something to tell them apart, like the suburb.`,
          });
          nameRef.current?.focus();
          return;
        case "restaurant_disabled":
          setErrors({
            name: `${result.name} is a restaurant that has been disabled. Turn it back on from the Locations page, or give this venue a different name.`,
          });
          nameRef.current?.focus();
          return;
        case "invalid":
          setErrors({ [result.field]: result.message });
          (result.field === "name" ? nameRef : addressRef).current?.focus();
          return;
        case "unauthorized":
          setErrors({
            form: "Only admins can add venues. Sign in again and try once more.",
          });
          return;
        default:
          setErrors({
            form: "The venue couldn't be added. Check your connection and try again.",
          });
      }
    });
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        className="sm:max-w-[460px]"
        data-testid="popup-venue-dialog"
      >
        <DialogHeader>
          <DialogTitle>New pop-up venue</DialogTitle>
          <DialogDescription>
            For an event away from our restaurants. Volunteers see this name
            and address on the shift.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="popup-venue-name">
              Venue name <span className="text-destructive">*</span>
            </Label>
            <Input
              ref={nameRef}
              id="popup-venue-name"
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                clearError("name");
              }}
              placeholder="e.g. St Peter's Hall"
              maxLength={MAX_VENUE_NAME_LENGTH}
              autoComplete="off"
              aria-invalid={Boolean(errors.name)}
              aria-describedby={
                errors.name ? "popup-venue-name-error" : undefined
              }
              className="h-11 rounded-xl"
              data-testid="popup-venue-name-input"
            />
            {errors.name && (
              <p
                id="popup-venue-name-error"
                role="alert"
                className="text-sm text-destructive"
                data-testid="popup-venue-name-error"
              >
                {errors.name}
              </p>
            )}
          </div>
          <div className="space-y-2">
            <Label htmlFor="popup-venue-address">
              Address <span className="text-destructive">*</span>
            </Label>
            <Input
              ref={addressRef}
              id="popup-venue-address"
              value={address}
              onChange={(event) => {
                setAddress(event.target.value);
                clearError("address");
              }}
              placeholder="Street, suburb, city"
              maxLength={MAX_VENUE_ADDRESS_LENGTH}
              autoComplete="off"
              aria-invalid={Boolean(errors.address)}
              aria-describedby={
                errors.address
                  ? "popup-venue-address-error"
                  : "popup-venue-address-help"
              }
              className="h-11 rounded-xl"
              data-testid="popup-venue-address-input"
            />
            {errors.address ? (
              <p
                id="popup-venue-address-error"
                role="alert"
                className="text-sm text-destructive"
              >
                {errors.address}
              </p>
            ) : (
              <p
                id="popup-venue-address-help"
                className="text-sm text-muted-foreground"
              >
                Volunteers get map directions from this address.
              </p>
            )}
          </div>
          <p className="rounded-xl bg-muted/60 px-4 py-3 text-sm text-muted-foreground">
            Each venue keeps its own name and address, so shifts already in
            volunteers&apos; history never change. Back at the same place
            again? Choose it from the list instead.
          </p>
          {errors.form && (
            <p role="alert" className="text-sm text-destructive">
              {errors.form}
            </p>
          )}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => handleOpenChange(false)}
              disabled={pending}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={pending}
              data-testid="popup-venue-submit"
            >
              {pending ? (
                <>
                  <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                  Adding venue...
                </>
              ) : (
                <>
                  <PlusIcon className="mr-1.5 h-4 w-4" />
                  Add venue
                </>
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
