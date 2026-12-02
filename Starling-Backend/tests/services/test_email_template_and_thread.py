import pytest
from unittest.mock import MagicMock, patch
from services.email_template_service import load_template, render_template, RemoveImagesParser
from services.email_thread_service import EmailThreadService

def test_render_template():
    tpl = "Hello {{name}}, welcome to {{org}}!"
    ctx = {"name": "Alice", "org": "MIPS"}
    res = render_template(tpl, ctx)
    assert res == "Hello Alice, welcome to MIPS!"

def test_load_template():
    with patch("builtins.open", MagicMock()) as mock_open:
        mock_file = MagicMock()
        mock_file.read.return_value = "<html>Content</html>"
        mock_open.return_value.__enter__.return_value = mock_file

        content = load_template("test_template.html")
        assert content == "<html>Content</html>"

def test_remove_images_parser():
    parser = RemoveImagesParser()
    parser.feed("<p>Hello <img src='test.png'/> World</p>")
    res = parser.get_html()
    assert res == "<p>Hello  World</p>"

def test_email_thread_service_get_last_message_id_success_and_none():
    with patch.dict("os.environ", {"DYNAMODB_EMAIL_THREAD_TABLE": "thread-table", "AWS_REGION": "us-west-2"}):
        with patch("boto3.resource") as mock_boto:
            mock_table = MagicMock()
            mock_boto.return_value.Table.return_value = mock_table

            service = EmailThreadService()

            # Item exists
            mock_table.get_item.return_value = {"Item": {"last_message_id": "MSG-100"}}
            msg_id = service.get_last_message_id("TICK-1", "USER@MIPS.COM")
            assert msg_id == "MSG-100"
            mock_table.get_item.assert_called_with(Key={"ticket_key": "TICK-1", "recipient_email": "user@mips.com"})

            # Item does not exist
            mock_table.get_item.return_value = {}
            assert service.get_last_message_id("TICK-1", "user@mips.com") is None

def test_email_thread_service_get_last_message_id_exception():
    with patch.dict("os.environ", {"DYNAMODB_EMAIL_THREAD_TABLE": "thread-table", "AWS_REGION": "us-west-2"}):
        with patch("boto3.resource") as mock_boto:
            mock_table = MagicMock()
            mock_table.get_item.side_effect = Exception("DynamoDB error")
            mock_boto.return_value.Table.return_value = mock_table

            service = EmailThreadService()
            assert service.get_last_message_id("TICK-1", "user@mips.com") is None

def test_email_thread_service_save_last_message_id():
    with patch.dict("os.environ", {"DYNAMODB_EMAIL_THREAD_TABLE": "thread-table", "AWS_REGION": "us-west-2"}):
        with patch("boto3.resource") as mock_boto:
            mock_table = MagicMock()
            mock_boto.return_value.Table.return_value = mock_table

            service = EmailThreadService()
            service.save_last_message_id("TICK-1", "USER@MIPS.COM", "MSG-200")
            mock_table.put_item.assert_called_once()

            # Test exception handling
            mock_table.put_item.side_effect = Exception("Write error")
            service.save_last_message_id("TICK-1", "user@mips.com", "MSG-200") # Should not raise
