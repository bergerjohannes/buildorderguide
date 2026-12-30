"use client";

import React, { useState, useEffect } from "react";
import DatabaseService from "@/lib/database";
import { getOptionLabel } from "@/lib/optionSearch";
import Combobox from "./Combobox";
import LoadingSpinner from "./LoadingSpinner";

const PLACEHOLDER_IMAGE_URL = "/images/Other/BuildImagePlaceholder.png";
const NO_IMAGE_VALUE = "no-image";

interface ImageSelectorProps {
  availableImages: string[];
  selectedImage?: string;
  onImageSelect: (imageName: string | undefined) => void;
  loading: boolean;
}

export default function ImageSelector({
  availableImages,
  selectedImage,
  onImageSelect,
  loading,
}: ImageSelectorProps) {
  const [imageUrls, setImageUrls] = useState<{ [key: string]: string }>({});

  useEffect(() => {
    const loadImageUrls = async () => {
      // Load URLs for all available images for the dropdown
      const imagePromises = availableImages.map(async (imageName) => {
        try {
          const url = await DatabaseService.getImageURLWithName(imageName);
          return { imageName, url };
        } catch {
          return { imageName, url: PLACEHOLDER_IMAGE_URL };
        }
      });

      // Wait for all images to load and update state in batch
      const results = await Promise.all(imagePromises);
      const imageUrlsMap: { [key: string]: string } = {};
      results.forEach(({ imageName, url }) => {
        imageUrlsMap[imageName] = url;
      });

      setImageUrls(imageUrlsMap);
    };

    if (availableImages.length > 0) {
      loadImageUrls();
    }
  }, [availableImages]);

  const getCurrentImageUrl = () => {
    if (!selectedImage) return PLACEHOLDER_IMAGE_URL;

    // Only show images if selectedImage is already a proper URL
    if (selectedImage.startsWith("http")) {
      return selectedImage;
    }

    // For any name-only values (like "Archer"), always show placeholder
    return PLACEHOLDER_IMAGE_URL;
  };

  const getSelectedImageName = () => {
    if (!selectedImage) return null;

    // If selectedImage is a URL, extract the image name from it
    if (selectedImage.startsWith("http")) {
      // Extract filename from URL (between %2F and .png or ?alt=)
      const matches = selectedImage.match(/%2F([^?]+)(?:\?|\.png)/);
      if (matches && matches[1]) {
        return decodeURIComponent(matches[1].replace(".png", ""));
      }
      return null;
    }

    // Otherwise, it's already an image name
    return selectedImage;
  };

  if (loading) {
    return (
      <div className="w-full h-32 bg-background rounded-default shadow-default flex items-center justify-center">
        <LoadingSpinner />
      </div>
    );
  }

  const selectedImageName = getSelectedImageName();

  return (
    <Combobox
      value={selectedImageName ?? NO_IMAGE_VALUE}
      options={[
        { value: NO_IMAGE_VALUE, label: "No image" },
        ...availableImages.map((imageName) => ({ value: imageName })),
      ]}
      onChange={(value) =>
        onImageSelect(value === NO_IMAGE_VALUE ? undefined : value)
      }
      ariaLabel="Build image"
      displayText={selectedImageName || "No image selected"}
      icon={
        <OptionImage url={getCurrentImageUrl()} className="w-16 h-16 mr-3" />
      }
      triggerClassName="w-full bg-background dark:bg-muted dark:hover:bg-interactive-hover rounded-default shadow-default hover:shadow-hover p-3 transition-all duration-300"
      inputClassName="text-sm font-medium"
      menuClassName="right-0 mt-1"
      optionClassName="space-x-3 p-3 text-sm"
      renderOption={(option) => (
        <>
          <OptionImage
            url={imageUrls[option.value] || PLACEHOLDER_IMAGE_URL}
            className="w-12 h-12"
          />
          <span>{getOptionLabel(option)}</span>
        </>
      )}
    />
  );
}

function OptionImage({ url, className }: { url: string; className: string }) {
  return (
    <img
      src={url}
      alt=""
      className={`shrink-0 object-cover rounded-default ${className}`}
      onError={(e) => {
        e.currentTarget.src = PLACEHOLDER_IMAGE_URL;
      }}
    />
  );
}
