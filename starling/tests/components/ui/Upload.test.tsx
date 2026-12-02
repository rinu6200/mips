import React from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { Upload } from "@/components/ui/Upload/Upload";

const mockShowToast = jest.fn();
jest.mock("@/components/ui/Toast/Toast", () => ({
  useToast: () => ({
    showToast: mockShowToast,
  }),
}));

jest.mock("@/utils/fileUtils", () => ({
  normalizeFilesForUpload: jest.fn(async (files: File[]) => files),
}));

describe("Upload Component", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("renders upload dropzone and selected files", () => {
    const handleFilesSelect = jest.fn();
    const files = [new File(["content1"], "doc.pdf", { type: "application/pdf" })];

    render(
      <Upload
        selectedFiles={files}
        onFilesSelect={handleFilesSelect}
        accept=".pdf,.png"
      />
    );

    expect(screen.getByText(/click to upload or drag and drop/i)).toBeInTheDocument();
    expect(screen.getByText("doc.pdf")).toBeInTheDocument();
  });

  it("handles file input change and blocks disallowed file formats", async () => {
    const handleFilesSelect = jest.fn();
    const { container } = render(
      <Upload selectedFiles={[]} onFilesSelect={handleFilesSelect} />
    );

    const input = container.querySelector('input[type="file"]') as HTMLInputElement;

    const validFile = new File(["valid"], "notes.txt", { type: "text/plain" });
    const blockedFile = new File(["blocked"], "script.exe", { type: "application/x-msdownload" });

    fireEvent.change(input, {
      target: { files: [validFile, blockedFile] },
    });

    await waitFor(() => {
      expect(mockShowToast).toHaveBeenCalledWith(
        expect.stringContaining("script.exe"),
        "error"
      );
      expect(handleFilesSelect).toHaveBeenCalledWith([validFile]);
    });
  });

  it("handles drop event", async () => {
    const handleFilesSelect = jest.fn();
    const { container } = render(
      <Upload selectedFiles={[]} onFilesSelect={handleFilesSelect} />
    );

    const dropzone = container.querySelector(".border-dashed")!;
    const droppedFile = new File(["data"], "image.png", { type: "image/png" });

    fireEvent.dragOver(dropzone);
    fireEvent.drop(dropzone, {
      dataTransfer: {
        files: [droppedFile],
      },
    });

    await waitFor(() => {
      expect(handleFilesSelect).toHaveBeenCalledWith([droppedFile]);
    });
  });

  it("handles remove file button click", () => {
    const handleFilesSelect = jest.fn();
    const files = [
      new File(["content1"], "file1.png", { type: "image/png" }),
      new File(["content2"], "file2.png", { type: "image/png" }),
    ];

    render(
      <Upload selectedFiles={files} onFilesSelect={handleFilesSelect} />
    );

    const removeButtons = screen.getAllByRole("button");
    fireEvent.click(removeButtons[0]);

    expect(handleFilesSelect).toHaveBeenCalledWith([files[1]]);
  });

  it("handles dropzone click to trigger file input click", () => {
    const handleFilesSelect = jest.fn();
    const { container } = render(
      <Upload selectedFiles={[]} onFilesSelect={handleFilesSelect} />
    );

    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    const clickSpy = jest.spyOn(input, "click");

    const dropzone = container.querySelector(".border-dashed")!;
    fireEvent.click(dropzone);

    expect(clickSpy).toHaveBeenCalled();
  });

  it("handles falsy files or blocked-only files in change and drop", async () => {
    const handleFilesSelect = jest.fn();
    const { container } = render(
      <Upload selectedFiles={[]} onFilesSelect={handleFilesSelect} />
    );

    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    const dropzone = container.querySelector(".border-dashed")!;

    // 1. Change event with empty target.files
    fireEvent.change(input, {
      target: { files: [] },
    });
    expect(handleFilesSelect).not.toHaveBeenCalled();

    // 2. Change event with blocked only file (files.length === 0 after filter)
    const blockedFile = new File(["blocked"], "bad.exe", { type: "application/x-msdownload" });
    fireEvent.change(input, {
      target: { files: [blockedFile] },
    });
    expect(handleFilesSelect).not.toHaveBeenCalled();

    // 3. Drop event with empty dataTransfer.files
    fireEvent.drop(dropzone, {
      dataTransfer: { files: [] },
    });
    expect(handleFilesSelect).not.toHaveBeenCalled();

    // 4. Drop event with blocked only file
    fireEvent.drop(dropzone, {
      dataTransfer: { files: [blockedFile] },
    });
    expect(handleFilesSelect).not.toHaveBeenCalled();
  });
});
