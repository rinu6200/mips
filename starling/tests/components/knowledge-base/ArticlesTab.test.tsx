import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import "@testing-library/jest-dom";
import { ArticlesTab } from "@/components/knowledge-base/ArticlesTab";
import { ArticleItem } from "@/types/articles";

jest.mock("@/components/knowledge-base/ArticlesTable", () => ({
  ArticlesTable: ({ data, onSort, sortConfig, loading, pagination }: any) => (
    <div data-testid="articles-table">
      <div data-testid="loading-state">{loading ? "Loading" : "Ready"}</div>
      <div data-testid="sort-key">{sortConfig ? `${sortConfig.key}-${sortConfig.direction}` : "None"}</div>
      <button onClick={() => onSort("title")}>Sort by Title</button>
      <button onClick={() => onSort("author")}>Sort by Author</button>
      <ul>
        {data.map((item: any, idx: number) => (
          <li key={idx} data-testid={`item-${idx}`}>
            {item.title} - {item.author}
          </li>
        ))}
      </ul>
      <div data-testid="page-info">Page {pagination.currentPage} of {pagination.totalPages}</div>
    </div>
  ),
}));

describe("ArticlesTab Component", () => {
  const sampleArticles: ArticleItem[] = [
    {
      id: "1",
      title: "Zebra Crossing Guide",
      author: "Bob",
      summary: "About zebras",
      category: "Guides",
      updatedAt: "2026-01-01",
    } as any,
    {
      id: "2",
      title: "Alpha Architecture",
      author: "Alice",
      summary: "About alpha",
      category: "Architecture",
      updatedAt: "2026-01-02",
    } as any,
    {
      id: "3",
      title: "Alpha Architecture",
      author: "Charlie",
      summary: "Duplicate title",
      category: "Architecture",
      updatedAt: "2026-01-03",
    } as any,
  ];

  const paginationProps = {
    currentPage: 1,
    totalPages: 5,
    pageSize: 10,
    totalItems: 50,
    onPageChange: jest.fn(),
  };

  it("renders with unsorted data initially", () => {
    render(<ArticlesTab data={sampleArticles} pagination={paginationProps} />);

    expect(screen.getByTestId("loading-state")).toHaveTextContent("Ready");
    expect(screen.getByTestId("sort-key")).toHaveTextContent("None");
    expect(screen.getByTestId("item-0")).toHaveTextContent("Zebra Crossing Guide");
    expect(screen.getByTestId("item-1")).toHaveTextContent("Alpha Architecture");
  });

  it("sorts ascending, descending, and on different keys", () => {
    render(<ArticlesTab data={sampleArticles} pagination={paginationProps} />);

    const sortByTitleBtn = screen.getByRole("button", { name: "Sort by Title" });

    // Click 1: sort by title asc
    fireEvent.click(sortByTitleBtn);
    expect(screen.getByTestId("sort-key")).toHaveTextContent("title-asc");
    expect(screen.getByTestId("item-0")).toHaveTextContent("Alpha Architecture");
    expect(screen.getByTestId("item-2")).toHaveTextContent("Zebra Crossing Guide");

    // Click 2: sort by title desc
    fireEvent.click(sortByTitleBtn);
    expect(screen.getByTestId("sort-key")).toHaveTextContent("title-desc");
    expect(screen.getByTestId("item-0")).toHaveTextContent("Zebra Crossing Guide");

    // Click 3: sort by title asc again (toggling prev?.direction === 'desc')
    fireEvent.click(sortByTitleBtn);
    expect(screen.getByTestId("sort-key")).toHaveTextContent("title-asc");

    // Click 4: sort by different key (author) -> defaults to asc
    const sortByAuthorBtn = screen.getByRole("button", { name: "Sort by Author" });
    fireEvent.click(sortByAuthorBtn);
    expect(screen.getByTestId("sort-key")).toHaveTextContent("author-asc");
    expect(screen.getByTestId("item-0")).toHaveTextContent("Alice");
    expect(screen.getByTestId("item-1")).toHaveTextContent("Bob");
    expect(screen.getByTestId("item-2")).toHaveTextContent("Charlie");

    // Click 5: sort by author desc
    fireEvent.click(sortByAuthorBtn);
    expect(screen.getByTestId("sort-key")).toHaveTextContent("author-desc");
    expect(screen.getByTestId("item-0")).toHaveTextContent("Charlie");
  });
});
