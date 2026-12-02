# services/template_service.py

import os
from html.parser import HTMLParser

TEMPLATE_DIR = os.path.join(os.path.dirname(__file__), "..", "templates")


def load_template(template_name: str) -> str:
    path = os.path.join(TEMPLATE_DIR, template_name)
    with open(path, "r", encoding="utf-8") as file:
        return file.read()


def render_template(template_str: str, context: dict) -> str:
    """
    Replace {{key}} with values from context
    """
    for key, value in context.items():
        template_str = template_str.replace(f"{{{{{key}}}}}", str(value))
    return template_str



class RemoveImagesParser(HTMLParser):
    def __init__(self):
        super().__init__()
        self.result = []
        self.skip_tag = False

    def handle_starttag(self, tag, attrs):
        if tag == "img":
            self.skip_tag = True
            return

        self.result.append(f"<{tag}>")

    def handle_endtag(self, tag):
        if tag == "img":
            self.skip_tag = False
            return

        self.result.append(f"</{tag}>")

    def handle_data(self, data):
        if not self.skip_tag:
            self.result.append(data)

    def get_html(self):
        return "".join(self.result)


